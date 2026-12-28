import { previewMarkup } from "../../../src/preview-markup"
import { previewMedia } from "./previewMedia"
import { hydrateSceneDocument, publishSceneImage, releaseSceneImages } from "./sceneResources"

// Both panes share a main thread, including answer matching and OCR.
let quietAt = 0, owner
function busy() { return performance.now() < quietAt }
function quiet() {
  if (!busy()) return Promise.resolve()
  return new Promise(resolve => setTimeout(resolve, quietAt - performance.now() + 1)).then(quiet)
}

export function afterIdle(callback, delay) {
  let idle, cancelled = false
  const run = () => quiet().then(() => { if (!cancelled) callback() })
  const timer = setTimeout(() => {
    if (window.requestIdleCallback) idle = window.requestIdleCallback(run, { timeout: 1200 })
    else run()
  }, delay)
  return () => { cancelled = true; clearTimeout(timer); if (idle != null) window.cancelIdleCallback(idle) }
}

export async function readAsset(requestPart, index, active) {
  const chunks = []
  let offset = 0
  while (active()) {
    const part = await requestPart("asset", { index, offset })
    if (part.url && part.key) return part
    if (!part.chunk) throw new Error("卡片资源读取失败")
    chunks.push(part.chunk)
    offset += part.chunk.length
    if (part.done) return { url: chunks.join("") }
  }
}

// Review already receives a complete generated document. Use the same
// resource scheduler locally, without another native detail request.
export function reviewSource(html) {
  const assets = []
  return { async send(_, { phase, index }) {
    if (phase === "first") {
      const indices = new Map()
      const markup = previewMarkup(html, value => {
        if (!indices.has(value)) indices.set(value,assets.push(value)-1)
        return indices.get(value)
      })
      return { complete:true, markup }
    }
    if (phase === "asset") {
      const value = assets[index]
      if (window.__MN_SCENE_ENABLED__ && value.startsWith("data:image/")) return publishSceneImage(value)
      return { chunk:value, done:true }
    }
    if (phase === "fallback") return { html }
    if (phase === "cancel") assets.length = 0
    return {}
  }}
}

// The iframe owns the DOM and decoded images for both phases. Only opaque
// indices cross in the markup. Scene URLs belong to this mount.
export function streamCard(frame, previewId, bridge, loaded, fallback, onReady) {
  const doc = frame.contentDocument
  const win = frame.contentWindow
  win.__mnProgressive = true
  let alive = true
  const active = () => alive && frame.isConnected
  const media = previewMedia(frame, active, afterIdle)
  const stage = frame.closest(".detailStage")
  const drawer = stage?.closest(".mistakeAutoHide")?.querySelector(".mistakeSidebar")
  async function settleDrawer() {
    const moves = drawer?.getAnimations?.().filter(animation => animation.transitionProperty === "transform")
    if (moves?.length) await Promise.all(moves.map(move => move.finished.catch(() => {})))
  }
  let timer, observer, completing = false, paused = false
  function hold(value) {
    if (value === paused) return
    paused = value
    bridge.send("detailPart", {previewId, phase:"hold", paused}).catch(() => {})
  }
  let panUntil = 0, zoomUntil = 0
  function scrolling() {
    const now = performance.now()
    return owner === frame && now < panUntil && now >= zoomUntil
  }
  function activity(zoom = false, pan = false) {
    owner = frame
    quietAt = performance.now() + 90
    if (zoom) { zoomUntil = quietAt; media.zoom() }
    if (pan) panUntil = quietAt
    if (completing) hold(true)
    if (timer) return
    stage?.classList.add("previewMoving")
    timer = setTimeout(async () => {
      await quiet()
      if (!alive) return
      hold(false)
      media.refresh()
      win.__mnUpgradeInk?.()
      timer = null
      stage?.classList.remove("previewMoving")
    }, 95)
  }
  const drawerMove = event => { if (event.target === drawer && event.propertyName === "transform") activity() }
  drawer?.addEventListener("transitionstart", drawerMove)
  win.__mnPreviewActivity = activity
  win.__mnPreviewBusy = busy
  win.__mnInkScrolling = scrolling
  win.__mnPreviewQuiet = quiet
  const requestPart = async (phase, data, ink = false) => {
    if (phase !== "cancel" && phase !== "first") {
      // Pace multi-part ink reads during scrolling. Full documents and image
      // decodes still wait for interaction to end.
      if (ink) {
        if (scrolling() && data.offset) await paint()
        while (active() && busy() && !scrolling()) await paint()
      } else await quiet()
      if (!active()) return {cancelled:true}
    }
    if (phase === "full") completing = true
    try { return await bridge.send("detailPart", { previewId, phase, ...data }) }
    finally { if (phase === "full") completing = false }
  }
  function trim() {
    media.trim()
    win.__mnTrimInk?.()
    if (active()) bridge.send("detailPart", { previewId, phase:"trim" }).catch(() => {})
  }
  function background() { if (document.hidden) trim() }
  document.addEventListener("visibilitychange", background)
  window.addEventListener("memorypressure", trim)
  const keys = [], resources = new Map(), sceneUrls = new Map()
  // The DOM owns loaded media. Share only in-flight reads and reuse the
  // existing image node when the second phase adds its drawing overlay.
  function resource(index, ink = false) {
    if (sceneUrls.has(index)) return Promise.resolve(sceneUrls.get(index))
    if (!resources.has(index)) {
      const pending = readAsset((phase,data) => requestPart(phase,data,ink), index, active).then(result => {
        if (result?.key) {
          if (active()) { keys.push(result.key); sceneUrls.set(index,result.url) }
          else releaseSceneImages([result.key])
        }
        return result?.url
      }).finally(() => resources.delete(index))
      resources.set(index, pending)
    }
    return resources.get(index)
  }
  win.__mnReadDrawing = index => resource(Number(index),true)
  const paint = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)))
  let firstPass = true
  const pending = new Set(), nearby = new Set()
  const hiddenImage = img => frame.closest('[aria-hidden="true"]') || img.closest("details:not([open]),[hidden]")
  // Only keep references to images in this document. Repeated excerpts can
  // share their original URL without another native read or a Base64 cache.
  const loadedImages = new Map()
  async function loadImage(img, lead = false) {
    const index = img.dataset.previewImage
    const needed = () => active() && img.isConnected && !hiddenImage(img) && (lead || nearby.has(img))
    if (!needed()) return false
    if (img.hasAttribute("data-low")) {
      await img.decode?.().catch(() => {})
      await paint()
      await quiet()
      if (!needed()) return false
    }
    const existing = loadedImages.get(index)
    const url = (existing?.isConnected && existing.getAttribute("src")) || await resource(Number(index))
    await quiet()
    if (!needed()) return false
    delete img.dataset.low
    img.addEventListener("load", () => { if (active()) media.remember(img) }, { once:true })
    img.addEventListener("error", () => { if (active() && img.isConnected) recover() }, { once:true })
    img.src = url
    loadedImages.set(index, img)
    return true
  }
  let pumping = false
  async function pump() {
    if (pumping) return
    pumping = true
    try {
      while (active() && pending.size) {
        await quiet()
        if (!active()) return
        const img = pending.values().next().value
        pending.delete(img)
        if (!img || !img.isConnected || img.hasAttribute("src") && !img.hasAttribute("data-low")) continue
        if (frame.closest('[aria-hidden="true"]')) {
          pending.add(img)
          return
        }
        if (!await loadImage(img)) continue
        if (img.decode) await img.decode().catch(() => {})
        await paint()
      }
    } catch { if (active()) recover() }
    finally { pumping = false }
  }
  function resume() {
    media.refresh()
    if (frame.closest('[aria-hidden="true"]')) return
    for (const img of nearby) if (!hiddenImage(img)) pending.add(img)
    pump()
    win.__mnUpgradeInk?.()
  }
  const visibility = new MutationObserver(resume)
  doc.addEventListener("toggle",resume,true)
  visibility.observe(doc.body,{attributes:true,subtree:true,attributeFilter:["hidden"]})
  const pane = frame.closest(".cardFrame")
  if (pane) visibility.observe(pane, { attributes:true, attributeFilter:["aria-hidden"] })
  async function render(part) {
    if (drawer) await settleDrawer()
    if (!firstPass) await quiet()
    if (!active() || part.cancelled) return
    pending.clear()
    nearby.clear()
    observer?.disconnect()
    observer = undefined
    win.__mnStopDrawings?.()
    const previous = new Map()
    if (!firstPass) for (const img of doc.querySelectorAll("img[data-preview-image]")) {
      const index = img.dataset.previewImage
      if (!previous.has(index)) previous.set(index, img)
    }
    hydrateSceneDocument(doc, part.markup, () => {}, true)
    loadedImages.clear()
    const images = Array.from(doc.querySelectorAll("img[data-preview-image]"), img => {
      const existing = previous.get(img.dataset.previewImage)
      if (!existing) return img
      if (existing !== img && existing.isConnected) return img
      if (existing !== img) img.replaceWith(existing)
      previous.delete(img.dataset.previewImage)
      if (existing.hasAttribute("src") && !existing.hasAttribute("data-low")) loadedImages.set(img.dataset.previewImage, existing)
      return existing
    })
    for (const img of images) if (!img.hasAttribute("src")) media.show(img)
    loaded()
    const lead = firstPass && images[0]
    firstPass = false
    if (lead && !frame.closest('[aria-hidden="true"]') && !lead.hasAttribute("data-low") && !lead.closest("details:not([open]),[hidden]")) {
      // Leave first-paint scheduling to the browser. Explicit decode() delayed
      // interaction and forcing async deferred the first load in WebKit.
      // Offscreen images still decode asynchronously, one at a time.
      await loadImage(lead,true)
      if (!active()) return
    }
    const deferred = images.filter(img => !img.hasAttribute("src") || img.hasAttribute("data-low"))
    if (deferred.length && win.IntersectionObserver) {
      observer = new win.IntersectionObserver((entries, source) => {
        if (!active() || source !== observer) return
        for (const {target, isIntersecting} of entries) {
          if (isIntersecting) { nearby.add(target); pending.add(target) }
          else { nearby.delete(target); pending.delete(target) }
        }
        pump()
      }, { root:doc.querySelector("[data-preview-scroll]"), rootMargin:"240px" })
    }
    for (const img of deferred) {
      img.decoding = "async"
      if (observer) observer.observe(img)
      else { nearby.add(img); pending.add(img) }
    }
    if (pending.size) pump()
    // Keep the CSS selector without copying Base64 into the DOM. The
    // drawing scheduler requests bytes only after the layer becomes visible.
    for (const canvas of doc.querySelectorAll("canvas[data-preview-drawing]")) {
      canvas.setAttribute("data-drawing", "")
    }
    if (active() && doc.querySelector("canvas[data-drawing]")) {
      win.__mnRenderDrawings()
    }
  }
  async function start() {
    if (drawer) await settleDrawer()
    if (!active()) return
    const first = await requestPart("first")
    await render(first)
    if (!first.complete && active()) {
      await paint()
      if (!active()) return
      const full = await requestPart("full")
      // A plain card can already be complete in the excerpt. Preserve its
      // live nodes, loaded images, scroll position and input listeners.
      if (full.markup !== first.markup) await render(full)
    }
    if (active()) onReady?.(previewId)
  }
  let recovering = false
  async function recover() {
    if (!active() || recovering) return
    recovering = true
    try {
      const result = await requestPart("fallback")
      if (active()) { fallback(result.html); onReady?.(previewId) }
    } catch { if (active()) fallback(null) }
  }
  start().catch(recover)
  return () => {
    if (!alive) return
    alive = false
    if (owner === frame) { owner = undefined; quietAt = 0 }
    document.removeEventListener("visibilitychange", background)
    window.removeEventListener("memorypressure", trim)
    observer?.disconnect()
    pending.clear()
    loadedImages.clear()
    drawer?.removeEventListener("transitionstart", drawerMove)
    visibility.disconnect()
    doc.removeEventListener("toggle",resume,true)
    nearby.clear()
    media.stop()
    clearTimeout(timer)
    if (timer) stage?.classList.remove("previewMoving")
    delete win.__mnPreviewActivity
    delete win.__mnPreviewBusy
    delete win.__mnInkScrolling
    delete win.__mnPreviewQuiet
    win.__mnStopDrawings?.()
    delete win.__mnReadDrawing
    for (const canvas of doc.querySelectorAll("canvas")) canvas.width = canvas.height = 0
    for (const img of doc.images) img.removeAttribute("src")
    releaseSceneImages(keys)
    sceneUrls.clear()
    resources.clear()
    requestPart("cancel").catch(() => {})
  }
}
