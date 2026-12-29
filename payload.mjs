import { gzipSync } from "node:zlib"

const pngPrefix = "data:image/png;base64,"
const minBytes = 16 * 1024

// Preserve animation, orientation, embedded color profiles and high bit depth.
function simplePng(bytes) {
  if (bytes.length < 33 || bytes.readBigUInt64BE() !== 0x89504e470d0a1a0an) return false
  if (bytes[24] > 8 || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 16_000_000) return false
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const type = bytes.toString("ascii", offset + 4, offset + 8)
    if (["acTL", "iCCP", "eXIf", "cICP"].includes(type)) return false
    if (type === "IEND") return true
    offset += 12 + bytes.readUInt32BE(offset)
  }
  return false
}

async function webpUrl(url) {
  if (typeof url !== "string" || url.length < minBytes || !url.startsWith(pngPrefix)) return url
  try {
    const bytes = Buffer.from(url.slice(pngPrefix.length), "base64")
    if (!simplePng(bytes)) return url
    const result = await new Bun.Image(bytes).webp({ lossless: true }).dataurl()
    return result.length < url.length ? result : url
  } catch {
    return url
  }
}

async function optimizeImages(raw, signal) {
  if (!globalThis.Bun?.Image || !raw.includes(pngPrefix)) return raw
  let request
  try {
    request = JSON.parse(raw.toString("utf8"))
  } catch {
    return raw
  }
  const messages = request?.input ?? request?.messages
  if (!Array.isArray(messages)) return raw
  let changed = false
  for (const item of messages) {
    const parts = item?.content ?? item?.output
    if (!Array.isArray(parts)) continue
    for (const part of parts) {
      const image = part?.type === "input_image" ? part : part?.type === "image_url" ? part.image_url : null
      if (!image) continue
      const field = image === part ? "image_url" : "url"
      signal?.throwIfAborted()
      const replacement = await webpUrl(image[field])
      if (replacement !== image[field]) {
        image[field] = replacement
        changed = true
      }
    }
  }
  return changed ? Buffer.from(JSON.stringify(request)) : raw
}

export async function prepareBody(body, headers, signal, env = process.env, provider = "keyruo") {
  const mode = env.KEYRUO_COMPRESSION ?? "gzip"
  if (!body || headers.has("content-encoding") || mode === "off") return body
  if (typeof body === "string" && Buffer.byteLength(body) < minBytes) return body
  const raw = typeof body === "string" ? Buffer.from(body) : Buffer.from(await new Response(body).arrayBuffer())
  if (raw.length < minBytes) return raw
  const optimized = env.KEYRUO_WEBP === "off" ? raw : await optimizeImages(raw, signal)
  signal?.throwIfAborted()
  const useZstd = mode === "zstd" && globalThis.Bun?.zstdCompressSync
  const packed = useZstd ? Bun.zstdCompressSync(optimized) : gzipSync(optimized, { level: 3 })
  const smaller = packed.length < optimized.length
  if (smaller) headers.set("content-encoding", useZstd ? "zstd" : "gzip")
  const result = smaller ? packed : optimized
  if (env.KEYRUO_DEBUG === "1") {
    console.warn(provider + "-size", raw.length, optimized.length, result.length, headers.get("content-encoding"))
  }
  return result
}
