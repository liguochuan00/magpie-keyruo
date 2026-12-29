import { curlFetch, localProxy } from "./transport.mjs"
import { prepareBody } from "./payload.mjs"

const providerId = "keyruo-native"
const baseURL = "https://api.keyruo.com/v1"
const defaults = ["gpt-6.3-astra", "gpt-6.1-sol"]

function modelList(ids) {
  return Object.fromEntries(ids.map(id => [id, {
    id,
    name: id,
    reasoning: true,
    tool_call: true,
  }]))
}

function send(key, input, init = {}) {
  const url = new URL(input)
  if (url.origin !== "https://api.keyruo.com" || !url.pathname.startsWith("/v1/") || url.username || url.password) {
    throw new Error("Expected a Keyruo v1 endpoint")
  }
  const headers = new Headers(init.headers)
  for (const name of [...headers.keys()]) {
    if (name.startsWith("x-magpie-") || name.startsWith("x-forwarded-")) {
      headers.delete(name)
    }
  }
  for (const name of ["host", "content-length", "cookie", "proxy-authorization", "x-api-key", "x-openai-actor-authorization"]) {
    headers.delete(name)
  }
  headers.set("authorization", "Bearer " + key)
  if (url.pathname === "/v1/responses" && init.method?.toUpperCase() === "POST") {
    return prepareBody(init.body, headers, init.signal).then(body =>
      transmit(url, { ...init, headers, body })
    )
  }
  return transmit(url, { ...init, headers })
}

function transmit(url, init) {
  if (process.platform === "win32" && typeof Bun !== "undefined") {
    const proxy = localProxy(process.env)
    if (proxy) return curlFetch(url.href, init, proxy)
  }
  return fetch(url.href, { ...init, redirect: "error", proxy: false })
}

export default async function KeyruoPlugin() {
  return {
    async config(config) {
      config.provider ??= {}
      config.provider[providerId] ??= {
        name: "Keyruo Native",
        npm: "@ai-sdk/openai",
        api: baseURL,
        passthrough: true,
        models: modelList(defaults),
      }
    },
    auth: {
      provider: providerId,
      methods: [{ type: "api", label: "Keyruo API Key" }],
      async loader(getAuth) {
        const auth = await getAuth()
        if (auth?.type !== "api" || !auth.key) throw new Error("Please sign in to Keyruo")
        return {
          baseURL,
          fetch: (input, init) => send(auth.key, input, init),
        }
      },
    },
    provider: {
      id: providerId,
      async models(provider, { auth } = {}) {
        if (auth?.type !== "api" || !auth.key) return provider.models
        const response = await send(auth.key, baseURL + "/models", {
          signal: AbortSignal.timeout(20000),
        })
        if (!response.ok) {
          throw new Error("Keyruo model discovery failed (HTTP " + response.status + ")")
        }
        const { data } = await response.json()
        const ids = data.map(model => model?.id).filter(id =>
          typeof id === "string" && /^gpt-[a-z0-9._-]+$/i.test(id)
        )
        if (!ids.length) throw new Error("No GPT models returned by Keyruo")
        return modelList(ids)
      },
    },
  }
}
