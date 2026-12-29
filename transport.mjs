// Only use a local HTTP proxy explicitly configured by Magpie or the user.
export function localProxy(env, setting = "KEYRUO_PROXY") {
  const proxy = env[setting] ?? env.MAGPIE_HTTPS_PROXY ?? env.HTTPS_PROXY ?? env.https_proxy
  if (!proxy || proxy === "direct") return null
  const match = /^http:\/\/(127\.0\.0\.1|localhost):([0-9]{1,5})\/?$/i.exec(proxy)
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535) return null
  return proxy
}

export function curlOptions(url, proxy, headers, method) {
  const args = [
    "--disable", "--silent", "--no-buffer", "--include", "--suppress-connect-headers",
    "--http1.1", "--globoff", "--connect-timeout", "20", "--proxy", proxy,
    "--header", "Expect:", "--header", "Accept-Encoding: identity",
  ]
  // Keep credentials and payloads out of process arguments and files.
  const env = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR }
  let index = 0
  for (const [name, value] of headers) {
    if (["accept-encoding", "expect", "connection", "transfer-encoding"].includes(name)) continue
    const variable = "KEYRUO_HEADER_" + index++
    env[variable] = name + ": " + value
    args.push("--variable", "%" + variable, "--expand-header", "{{" + variable + "}}")
  }
  if (method === "POST") args.push("--data-binary", "@-")
  args.push("--url", url)
  return { args, env }
}

async function* responseChunks(proc) {
  for await (const chunk of proc.stdout) yield chunk
  const code = await proc.exited
  if (code) throw new Error("Upstream curl failed (exit " + code + ")")
}

export async function readResponse(chunks, cancel) {
  let buffer = Buffer.alloc(0)
  for (;;) {
    const { value, done } = await chunks.next()
    if (done) throw new Error("Missing HTTP response from upstream")
    buffer = Buffer.concat([buffer, value])
    const end = buffer.indexOf("\r\n\r\n")
    if (end < 0) {
      if (buffer.length > 65536) throw new Error("Upstream response headers too large")
      continue
    }
    const [line, ...fields] = buffer.toString("latin1", 0, end).split("\r\n")
    const status = Number(line.split(" ")[1])
    if (!Number.isInteger(status) || status < 200 || (status >= 300 && status < 400)) {
      throw new Error("Unexpected upstream status " + status)
    }
    const headers = new Headers()
    for (const field of fields) {
      const colon = field.indexOf(":")
      if (colon > 0) headers.append(field.slice(0, colon), field.slice(colon + 1).trim())
    }
    headers.delete("transfer-encoding")
    headers.delete("connection")
    if (status === 204 || status === 205) {
      cancel()
      return new Response(null, { status, headers })
    }
    const body = new ReadableStream({
      start(controller) {
        const first = buffer.subarray(end + 4)
        if (first.length) controller.enqueue(first)
      },
      async pull(controller) {
        const next = await chunks.next()
        if (next.done) controller.close()
        else controller.enqueue(next.value)
      },
      cancel,
    })
    return new Response(body, { status, headers })
  }
}

export async function curlFetch(url, init, proxy) {
  const { signal, headers } = init
  signal?.throwIfAborted()
  const method = (init.method ?? "GET").toUpperCase()
  if (!["GET", "POST"].includes(method)) throw new Error("Unsupported upstream method")
  const { args, env } = curlOptions(url, proxy, headers, method)
  const stdin = method === "POST" ? await new Response(init.body).arrayBuffer() : "ignore"
  signal?.throwIfAborted()
  const proc = Bun.spawn([env.SystemRoot + "\\System32\\curl.exe", ...args], {
    env, stdin, stdout: "pipe", stderr: "ignore",
  })
  const cancel = () => {
    if (proc.exitCode === null) proc.kill()
  }
  signal?.addEventListener("abort", cancel, { once: true })
  proc.exited.then(() => signal?.removeEventListener("abort", cancel))
  try {
    return await readResponse(responseChunks(proc), cancel)
  } catch (error) {
    cancel()
    throw error
  }
}
