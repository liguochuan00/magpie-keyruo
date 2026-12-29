import { test } from "node:test"
import assert from "node:assert/strict"
import { curlOptions, localProxy, readResponse } from "../transport.mjs"

test("honors local Magpie proxies and explicit direct mode", () => {
  const env = { MAGPIE_HTTPS_PROXY: "http://127.0.0.1:7897" }
  assert.equal(localProxy(env), env.MAGPIE_HTTPS_PROXY)
  assert.equal(localProxy({ ...env, KEYRUO_PROXY: "direct" }), null)
  assert.equal(localProxy({ HTTPS_PROXY: "http://proxy.example:7897" }), null)
  assert.equal(localProxy({ HTTPS_PROXY: "http://localhost:88888" }), null)
})

test("curl uses stdin and keeps credentials out of its arguments", () => {
  const headers = new Headers({ authorization: "Bearer example", "accept-encoding": "gzip" })
  const { args, env } = curlOptions("https://api.keyruo.com/v1/responses", "http://localhost:7897", headers, "POST")
  assert.equal(args[0], "--disable")
  assert.ok(args.includes("@-"))
  assert.ok(args.includes("--no-buffer"))
  assert.ok(!args.join(" ").includes("Bearer"))
  assert.equal(env.KEYRUO_HEADER_0, "authorization: Bearer example")
})

test("streams split SSE headers and surfaces failures after the first event", async () => {
  async function* chunks() {
    yield Buffer.from("HTTP/1.1 200 OK\r\nContent-Ty")
    yield Buffer.from("pe: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\ndata: first\n\n")
    throw new Error("interrupted")
  }
  const response = await readResponse(chunks(), () => {})
  assert.equal(response.headers.get("content-type"), "text/event-stream")
  assert.equal(response.headers.get("transfer-encoding"), null)
  const reader = response.body.getReader()
  assert.equal((await reader.read()).value.toString(), "data: first\n\n")
  await assert.rejects(reader.read(), /interrupted/)
})

test("preserves HTTP errors and rejects redirects", async () => {
  async function* chunks(status) {
    yield Buffer.from("HTTP/1.1 " + status + " Error\r\n\r\ndetails")
  }
  const response = await readResponse(chunks(429), () => {})
  assert.equal(response.status, 429)
  assert.equal(await response.text(), "details")
  await assert.rejects(readResponse(chunks(307), () => {}), /307/)
})
