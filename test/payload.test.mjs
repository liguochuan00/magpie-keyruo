import { test } from "node:test"
import assert from "node:assert/strict"
import { gunzipSync } from "node:zlib"
import { prepareBody } from "../payload.mjs"

const text = JSON.stringify({ input: "压缩验证".repeat(5000) })

test("gzip round-trips Unicode, streams and typed arrays", async () => {
  for (const body of [text, Buffer.from(text), new Response(text).body]) {
    const headers = new Headers()
    const packed = await prepareBody(body, headers, null, {})
    assert.equal(headers.get("content-encoding"), "gzip")
    assert.equal(gunzipSync(packed).toString(), text)
  }
})

test("respects opt-out, small requests, cancellation and existing encodings", async () => {
  assert.equal(await prepareBody(text, new Headers(), null, { KEYRUO_COMPRESSION: "off" }), text)
  const headers = new Headers({ "content-encoding": "zstd" })
  assert.equal(await prepareBody(text, headers), text)
  assert.equal(await prepareBody("{}", new Headers()), "{}")
  await assert.rejects(prepareBody(text, new Headers(), AbortSignal.abort(), {}), { name: "AbortError" })
})

test("converts PNGs in messages and tool outputs without changing text or remote images", async t => {
  const prefix = "data:image/png;base64,"
  const png = Buffer.alloc(18000)
  png.writeBigUInt64BE(0x89504e470d0a1a0an)
  png.write("IEND", 12)
  const url = prefix + png.toString("base64")
  const part = { type: "input_image", image_url: url, detail: "high" }
  const remote = { ...part, image_url: "https://example.org/test.png" }
  const body = JSON.stringify({ input: [
    { role: "user", content: [part, remote, { type: "input_text", text: url }] },
    { type: "custom_tool_call_output", output: [part] },
    { type: "function_call_output", output: [part] },
  ] })
  const saved = globalThis.Bun
  t.after(() => { globalThis.Bun = saved })
  const webp = "data:image/webp;base64,AAAA"
  globalThis.Bun = { Image: class {
    webp(options) {
      assert.equal(options.lossless, true)
      return { dataurl: async () => webp }
    }
  } }
  const unpack = async env => JSON.parse(gunzipSync(await prepareBody(body, new Headers(), null, env)))
  const { input } = await unpack({})
  assert.deepEqual(input[0].content[0], { ...part, image_url: webp })
  assert.deepEqual(input[0].content[1], remote)
  assert.equal(input[0].content[2].text, url)
  assert.equal(input[1].output[0].image_url, webp)
  assert.equal(input[2].output[0].image_url, webp)
  const chat = { messages: [{ role: "user", content: [
    { type: "image_url", image_url: { url, detail: "high" } },
  ] }] }
  const packed = await prepareBody(JSON.stringify(chat), new Headers(), null, {})
  const converted = JSON.parse(gunzipSync(packed))
  assert.deepEqual(converted.messages[0].content[0].image_url, { url: webp, detail: "high" })
  assert.deepEqual(await unpack({ KEYRUO_WEBP: "off" }), JSON.parse(body))
})
