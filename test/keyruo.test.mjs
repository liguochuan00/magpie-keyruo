import { test } from "node:test"
import assert from "node:assert/strict"
import createPlugin from "../index.mjs"

const hooks = await createPlugin()
const auth = { type: "api", key: "test-only" }
const loader = await hooks.auth.loader(async () => auth)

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
