import { curlFetch, localProxy } from "./transport.mjs"
import { prepareBody } from "./payload.mjs"

const keyruo = {
  id: "keyruo-native",
  name: "Keyruo Native",
  origin: "https://api.keyruo.com",
  defaults: ["gpt-6.3-astra", "gpt-6.1-sol"],
  supported: /^gpt-[a-z0-9._-]+$/i,
}
const aihub = {
  id: "aihub",
  name: "AIHub",
  origin: "https://aihub.dog",
  defaults: ["gpt-6.3-astra", "deepseek-v4.1-flash-1214"],
  supported: /^(gpt|deepseek)-[a-z0-9._-]+$/i,
}

function modelList(ids) {
  return Object.fromEntries(ids.map(id => {
    const model = { id, name: id, reasoning: true, tool_call: true }
    if (id.startsWith("deepseek-")) {
      model.provider = { npm: "@ai-sdk/openai-compatible" }
    }
    return [id, model]
  }))
}

function send(service, key, input, init = {}) {
  const url = new URL(input)
  if (url.origin !== service.origin || !url.pathname.startsWith("/v1/") || url.username || url.password) {
    throw new Error("Expected a " + service.name + " v1 endpoint")
  }
  const headers = new Headers(init.headers)
  for (const name of [...headers.keys()]) {
    if (name.startsWith("x-magpie-") || name.startsWith("x-forwarded-")) headers.delete(name)
  }
  for (const name of ["host", "content-length", "cookie", "proxy-authorization", "x-api-key", "x-openai-actor-authorization"]) {
    headers.delete(name)
  }
  headers.set("authorization", "Bearer " + key)
  return transmit(service, url, { ...init, headers })
}

async function transmit(service, url, init) {
  const env = process.env
  const options = service === keyruo ? env : {
    KEYRUO_WEBP: env.AIHUB_WEBP,
    KEYRUO_COMPRESSION: env.AIHUB_COMPRESSION,
    KEYRUO_DEBUG: env.AIHUB_DEBUG,
  }
  const post = init.method?.toUpperCase() === "POST"
  if (post && ["/v1/responses", "/v1/chat/completions"].includes(url.pathname)) {
    init.body = await prepareBody(init.body, init.headers, init.signal, options, service.id)
  }
  if (process.platform === "win32" && typeof Bun !== "undefined") {
    const proxy = localProxy(env, service === aihub ? "AIHUB_PROXY" : "KEYRUO_PROXY")
    if (proxy) return curlFetch(url.href, init, proxy)
  }
  return fetch(url.href, { ...init, redirect: "error", proxy: false })
}

function providerHooks(service) {
  const baseURL = service.origin + "/v1"
  return {
    async config(config) {
      config.provider ??= {}
      config.provider[service.id] ??= {
        name: service.name,
        npm: "@ai-sdk/openai",
        api: baseURL,
        passthrough: true,
        models: modelList(service.defaults),
      }
    },
    auth: {
      provider: service.id,
      methods: [{ type: "api", label: service.name + " API Key" }],
      async loader(getAuth) {
        const auth = await getAuth()
        if (auth?.type !== "api" || !auth.key) throw new Error("Please sign in to " + service.name)
        return {
          baseURL,
          fetch: (input, init) => send(service, auth.key, input, init),
        }
      },
    },
    provider: {
      id: service.id,
      async models(provider, { auth } = {}) {
        if (auth?.type !== "api" || !auth.key) return provider.models
        const response = await send(service, auth.key, baseURL + "/models", {
          signal: AbortSignal.timeout(20000),
        })
        if (!response.ok) {
          throw new Error(service.name + " model discovery failed (HTTP " + response.status + ")")
        }
        const { data } = await response.json()
        const ids = data.map(model => model?.id).filter(id =>
          typeof id === "string" && service.supported.test(id)
        )
        if (!ids.length) throw new Error("No supported models returned by " + service.name)
        return modelList(ids)
      },
    },
  }
}

export default async function KeyruoPlugin() {
  return providerHooks(keyruo)
}

export async function AIHubPlugin() {
  return providerHooks(aihub)
}
