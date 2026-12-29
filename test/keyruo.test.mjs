import { test } from "node:test"
import assert from "node:assert/strict"
import createPlugin, { AIHubPlugin } from "../index.mjs"
import { gunzipSync } from "node:zlib"

const hooks = await createPlugin()
const auth = { type: "api", key: "test-only" }
const loader = await hooks.auth.loader(async () => auth)

test("AIHub isolates credentials and selects the protocol per model", async t => {
  const ai = await AIHubPlugin()
  const config = {}
  await hooks.config(config)
  await ai.config(config)
  const { aihub } = config.provider
  assert.equal(aihub.npm, "@ai-sdk/openai")
  assert.equal(aihub.models["deepseek-v4.1-flash-1214"].provider.npm, "@ai-sdk/openai-compatible")
  const account = await ai.auth.loader(async () => ({ type: "api", key: "test-aihub" }))
  assert.throws(() => account.fetch(loader.baseURL + "/responses"))
  assert.throws(() => loader.fetch(account.baseURL + "/responses"))
  const body = JSON.stringify({ messages: [{ role: "user", content: "x".repeat(20000) }] })
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://aihub.dog/v1/chat/completions")
    assert.equal(init.headers.get("authorization"), "Bearer test-aihub")
    assert.equal(gunzipSync(init.body).toString(), body)
    return new Response("ok")
  })
  await account.fetch(account.baseURL + "/chat/completions", { method: "POST", body })
})

test("Magpie registers Responses and discovers the account's GPT models", async t => {
  const config = {}
  await hooks.config(config)
  const provider = config.provider[hooks.auth.provider]
  assert.equal(provider.npm, "@ai-sdk/openai")
  assert.equal(provider.passthrough, true)
  assert.equal(await hooks.provider.models(provider), provider.models)
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.keyruo.com/v1/models")
    assert.equal(init.headers.get("authorization"), "Bearer test-only")
    return Response.json({ data: [{ id: "gpt-test" }, { id: "other" }, null] })
  })
  assert.deepEqual(Object.keys(await hooks.provider.models(provider, { auth })), ["gpt-test"])
})

test("preserves the request and SSE response while limiting credentials to Keyruo", async t => {
  const result = new Response("data: ok\\n\\n", { headers: { "content-type": "text/event-stream" } })
  const body = JSON.stringify({ stream: true })
  const signal = new AbortController().signal
  const spy = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.redirect, "error")
    assert.equal(init.proxy, false)
    assert.equal(init.headers.get("authorization"), "Bearer test-only")
    assert.equal(init.headers.get("x-magpie-caller-agent"), null)
    assert.equal(init.headers.get("cookie"), null)
    assert.equal(init.body, body)
    assert.equal(init.signal, signal)
    return result
  })
  assert.throws(() => loader.fetch("https://example.org/v1/responses"))
  assert.equal(spy.mock.callCount(), 0)
  const response = await loader.fetch(loader.baseURL + "/responses", {
    method: "POST", body, signal,
    headers: { "x-magpie-caller-agent": "local", cookie: "local", authorization: "local" },
  })
  assert.equal(response, result)
  assert.equal(response.bodyUsed, false)
})
