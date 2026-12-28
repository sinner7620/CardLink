import { previewMarkup } from "./preview-markup"
import { imageMimeFromBase64 } from "./base64"
import type { DetailPlan } from "./detail-plan"

type Part = { markup: string; assets: number[] }
type Resource = { hash?: string; image?: boolean; data?: string }
type Entry = {
  holdUntil?: number; inactive?: boolean; plan: DetailPlan; recordId: string; ticket: number; version?: string
  first?: Part; full?: Part; resources: Resource[]; bytes: number
}
const stores = new WeakMap<object, Map<string, Entry>>()
let sequence = 0

// Keep the visible pair available even for oversized cards. Only inactive
// documents count against the cache, never discard part of a live image.
function prune(store: Map<string, Entry>, current: string) {
  let bytes = 0, count = 0
  const live = new Set<boolean>()
  for (const [key, entry] of [...store].reverse()) {
    if (entry.recordId === current && !live.has(entry.plan.question)) {
      live.add(entry.plan.question)
      continue
    }
    // A speculative match or an abandoned excerpt is not a reusable document.
    if (entry.full && entry.version) {
      bytes += entry.bytes
      if (++count <= 2 && bytes <= 4 * 1024 * 1024) continue
    }
    if (!entry.inactive) entry.plan.release?.()
    store.delete(key)
  }
}

export function registerDetail(host: object, recordId: string, detail: any) {
  const store = stores.get(host) ?? new Map<string, Entry>()
  stores.set(host, store)
  function register(item: any) {
    const { previewPlan: plan, ...rest } = item
    if (!plan) return item
    for (const [key, entry] of store) {
      if (entry.plan.identity !== plan.identity) continue
      if (entry.version && entry.full && entry.version === plan.version()) {
        store.delete(key)
        entry.inactive = false
        entry.recordId = recordId
        store.set(key, entry)
        return { ...rest, previewId: key, cached: true }
      }
    }
    const key = "preview-" + ++sequence
    store.set(key, { recordId, plan, resources: [], ticket: 0, bytes: 0 })
    return { ...rest, previewId: key }
  }
  const result = register(detail)
  if (detail.answers) result.answers = detail.answers.map(register)
  prune(store, recordId)
  return result
}

function previewIndex(entry: Entry) {
  return (hash: string, image: boolean) => {
    const index = entry.resources.findIndex(item => item.hash === hash && item.image === image)
    return index < 0 ? entry.resources.push({hash, image}) - 1 : index
  }
}

function split(entry: Entry, html: string): Part {
  const assets = new Set<number>()
  const markup = previewMarkup(html, value => {
    let index = entry.resources.findIndex(item => item.data === value)
    if (index < 0) {
      index = entry.resources.push({data:value}) - 1
      entry.bytes += value.length * 2
    }
    return index
  })
  for (const match of markup.matchAll(/data-preview-(?:image|drawing)="(\d+)"/g)) assets.add(Number(match[1]))
  entry.bytes += markup.length * 2
  return { markup, assets: [...assets] }
}

export async function readDetailPart(host: object, payload: any, sceneMedia?: any) {
  const store = stores.get(host)
  const entry = store?.get(payload.previewId)
  if (!store || !entry) throw new Error("预览已过期")
  const { phase } = payload
  if (phase === "hold") {
    // A dropped release cannot leave the continuation parked permanently.
    entry.holdUntil = payload.paused ? Date.now() + 3000 : 0
    return {}
  }
  if (phase === "trim") {
    // Keep the current pair and their offsets, drop inactive documents.
    for (const [key, other] of store) {
      if (other.inactive && other.recordId !== entry.recordId) {
        other.plan.release?.()
        store.delete(key)
      }
    }
    return {}
  }
  if (phase === "cancel") {
    entry.holdUntil = 0
    entry.inactive = true
    entry.ticket++
    entry.plan.release?.()
    for (const item of entry.resources) if (item.hash) item.data = undefined
    // React keeps the selection when changing tabs. Keep its lightweight
    // plan usable on return, without pinning incomplete or large payloads.
    if (!entry.full || !entry.version || entry.bytes > 3 * 1024 * 1024) {
      entry.first = entry.full = undefined
      entry.version = undefined
      entry.resources = []
      entry.bytes = 0
    }
    return {}
  }
  if (phase === "asset") {
    const item = entry.resources[payload.index]
    if (!Number.isInteger(payload.index) || payload.index < 0 || !item) throw new Error("预览资源已过期")
    let data = item.data
    if (!data && item.hash) {
      const raw = entry.plan.media(item.hash)
      if (!raw) throw new Error("卡片资源暂不可读")
      data = item.image ? `data:${imageMimeFromBase64(raw.slice(0, 64))};base64,${raw}` : raw
    }
    if (!data) throw new Error("预览资源已过期")
    if (sceneMedia && data.startsWith("data:image/")) return sceneMedia.dataUri(data)
    const offset = Number(payload.offset || 0)
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= data.length) throw new Error("预览资源位置无效")
    const chunk = data.slice(offset, offset + 256 * 1024)
    const done = offset + chunk.length === data.length
    // Keep original hashed media only while the WebView is pulling chunks.
    if (item.hash) item.data = done ? undefined : data
    return { chunk, done }
  }
  if (phase === "first") {
    entry.inactive = false
    if (entry.full) return { ...entry.full, complete: true }
    return entry.first ??= split(entry, entry.plan.first(previewIndex(entry)))
  }
  if (phase === "full" && entry.full) return entry.full
  if (phase !== "fallback" && phase !== "full") throw new Error("未知预览阶段")
  const ticket = ++entry.ticket
  const active = () => ticket === entry.ticket && store.get(payload.previewId) === entry
  const version = entry.plan.version()
  const html = await entry.plan.complete(active, phase === "fallback", phase === "fallback" ? undefined : previewIndex(entry),
    () => (entry.holdUntil || 0) > Date.now())
  if (!html || !active()) return { cancelled: true }
  if (phase === "fallback") return { html }
  entry.full = split(entry, html)
  if (entry.first) entry.bytes -= entry.first.markup.length * 2
  entry.first = undefined
  entry.version = version && version === entry.plan.version() ? version : undefined
  entry.bytes += 2 * (entry.plan.identity.length + (entry.version?.length || 0))
  prune(store, entry.recordId)
  return entry.full
}
