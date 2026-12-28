import { removeDock, syncDock } from "./native-detail-dock"
import { loadAnswerPreview, configureReadingZoom } from "./answer-preview-mode"

type Entry = { html: string; view?: any; owner?: string; dock?: ReturnType<typeof syncDock> }
type Preview = { documents: Map<string, Entry>; groups: string[][] }
const previews = new WeakMap<object, Preview>()
let serial = 0

function remove(entry: Entry) {
  removeDock(entry.dock)
  entry.dock = undefined
  if (entry.view) {
    entry.view.hidden = true
    entry.view.delegate = null
    entry.view.removeFromSuperview()
    entry.view = undefined
  }
}

// Retain only native-generated documents. The positioning command never accepts HTML.
export function prepareDetail(host: any, detail: any) {
  if (!host?.addSubview || typeof UIWebView === "undefined" || !detail) return detail
  let state = previews.get(host)
  if (!state) {
    state = { documents: new Map(), groups: [] }
    previews.set(host, state)
  }
  const keys: string[] = []
  function remember(html: string) {
    if (!html) return
    const key = "card-" + ++serial
    state!.documents.set(key, { html })
    keys.push(key)
    return key
  }
  const result = { ...detail }
  if (detail.questionHtml) {
    result.nativePreviewKey = remember(detail.questionHtml)
    delete result.questionHtml
  }
  if (detail.answers?.length)
    result.answers = detail.answers.map(({ html, ...answer }: any) => ({
      ...answer,
      nativePreviewKey: remember(html),
    }))
  if (keys.length) state.groups.push(keys)
  // A question and its deferred answers can resolve in either order.
  while (state.groups.length > 4) {
    for (const key of state.groups.shift()!) {
      if (!state.documents.get(key)?.view) state.documents.delete(key)
    }
  }
  return result
}

export function positionDetail(host: any, payload: any) {
  const state = previews.get(host)
  const entry = state?.documents.get(payload?.key)
  if (payload?.fallback && entry) return { html: entry.html }
  if (!state || !entry || !payload.owner) return { available: false }
  if (payload.release && entry && state) {
    if (entry.owner === payload.owner) {
      remove(entry)
      if (!state.groups.some((group) => group.includes(payload.key))) state.documents.delete(payload.key)
    }
    return { available: true }
  }
  const box = payload.box
  if (!box) {
    if (entry?.view && entry.owner === payload.owner) {
      entry.view.hidden = true
      if (entry.dock) {
        entry.dock.dragging = false
        entry.dock.view.hidden = true
      }
    }
    return { available: true }
  }
  const { width, height } = host.bounds || host.frame
  const { left, top, right, bottom } = box
  if (
    ![width, height, left, top, right, bottom].every(Number.isFinite) ||
    left < 0 ||
    top < 0 ||
    right > 1 ||
    bottom > 1 ||
    left >= right ||
    top >= bottom
  )
    return { available: false }
  const frame = {
    x: left * width,
    y: top * height,
    width: (right - left) * width,
    height: (bottom - top) * height,
  }
  try {
    if (!entry.view) {
      const view = new UIWebView(frame)
      entry.view = view
      view.layer.masksToBounds = true
      host.addSubview(view)
      loadAnswerPreview(view, entry.html)
    } else if (
      entry.view.frame.x !== frame.x ||
      entry.view.frame.y !== frame.y ||
      entry.view.frame.width !== frame.width ||
      entry.view.frame.height !== frame.height
    ) {
      entry.view.frame = frame
      configureReadingZoom(entry.view)
    }
    entry.dock = syncDock(host, payload.owner, frame, payload.dock, entry.dock)
    entry.owner = payload.owner
    entry.view.hidden = false
    return { available: true }
  } catch {
    remove(entry)
    return { available: false }
  }
}
