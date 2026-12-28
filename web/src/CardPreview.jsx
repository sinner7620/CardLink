import { reviewSource, streamCard } from "./lib/detailStream"
import { trackReader } from "./lib/nativePreview"
import MNBridge from "./lib/mnBridge"
import React, { useEffect, useLayoutEffect, useState, useRef } from "react"
import { PageMemory } from "./ui/motion"
import { PreviewFrame } from "./SceneResources"

const commentOpenStates = new Map()

// 同一个组件覆盖详情原题/答案、复习原题/答案；导出是静态排版，不绑定交互手势。
export const CardPreview = React.memo(function CardPreview(props) {
  const memory = React.useContext(PageMemory)
  // A streamed frame starts empty. Its deferred runtime can load alongside
  // the detail request without decoding an image or mounting an answer.
  const [ready, setReady] = useState(props.previewId != null || !props.zoomSlot || !!props.nativePreviewKey || !!window.__MN_SCENE_ENABLED__)
  useEffect(() => {
    if (ready) return
    const frame = requestAnimationFrame(() => setReady(true))
    return () => cancelAnimationFrame(frame)
  }, [ready])
  const [failed, setFailed] = useState(null)
  const slot = useRef(null)
  const key = props.nativePreviewKey
  const native = key && key !== failed?.key
  useLayoutEffect(() => {
    if (!native) return
    let active = true
    const stop = trackReader(slot.current, key, payload => MNBridge.send("nativeCardPreview", payload), async () => {
      const result = await MNBridge.send("nativeCardPreview", { key, fallback:true }).catch(() => null)
      if (active) setFailed({ key, html: result?.html || props.html })
    })
    return () => { active = false; stop() }
  }, [native, key])
  if (!ready && !native) return null
  if (native) return <div ref={slot} role="region" aria-label={props.title} style={{ width:"100%", height:"100%" }} />
  if (key && !failed?.html) return <div role="alert" className="empty">预览已过期，请重新打开题目</div>
  const slotId = props.zoomSlot
  const saved = slotId && memory?.get(slotId)
  const zoom = props.zoom ?? (saved && saved.id === props.noteId ? saved.zoom : 100)
  const remember = value => {
    if (slotId && props.noteId) memory?.set(slotId, { id: props.noteId, zoom: value })
  }
  return <HtmlCardPreview key={props.previewId != null || props.review ? "stream" : props.noteId || "html"} {...props}
    zoom={zoom} onZoom={props.onZoom || remember} html={key ? failed.html : props.html} />
})

function HtmlCardPreview({ html, review, previewId: remoteId, onReady, title, zoom = 100, onZoom, onInteract, initialAutoHeight = false, defaultExpandedComments }) {
  const local = review && html?.includes('<article class="card">')
  const previewId = local ? html : remoteId
  const [error, setError] = useState()
  const fallback = error?.id === previewId ? error?.html : undefined
  const streamFrame = useRef(null)
  const stream = previewId != null && fallback === undefined
  const stop = useRef(null)

  const frameRef = useRef(null), cleanupRef = useRef(() => {})
  const commentsCleanup = useRef(() => {})
  const callbacks = useRef({ onZoom, onInteract })
  callbacks.current = { onZoom, onInteract }
  useEffect(() => {
    frameRef.current?.contentWindow?.__mnCardPreview?.setScale(zoom / 100)
  }, [zoom])
  useLayoutEffect(() => () => {
    commentsCleanup.current()
    cleanupRef.current()
    stop.current?.()
    frameRef.current = null
  }, [])
  function begin(frame) {
    if (!stream || !frame?.isConnected || !previewId || stop.current) return
    if (error) setError(undefined)
    frameRef.current = frame
    let fresh = true
    stop.current = streamCard(frame, local ? "review" : previewId, local ? reviewSource(html) : MNBridge, () => {
      loaded(fresh)
      fresh = false
    }, value => setError({ id:previewId, html:value || null }), onReady)
  }
  useLayoutEffect(() => {
    if (!stream) return
    begin(streamFrame.current)
    return () => {
      const frame = streamFrame.current
      if (!frame) return
      stop.current?.()
      stop.current = null
      commentsCleanup.current()
      cleanupRef.current(true)
      cleanupRef.current = () => {}
      frame.contentWindow?.__mnCardPreview?.suspend()
      const doc = frame.contentDocument
      doc?.querySelector("article.card")?.replaceChildren()
    }
  }, [stream, previewId])
  function loaded(fresh = false) {
    const frame = frameRef.current, win = frame?.contentWindow
    if (!win) return
    commentsCleanup.current()
    if (!previewId) cleanupRef.current()
    const existing = previewId && fallback === undefined && win.__mnCardPreview
    const controller = win.__mnMountCardPreview()
    if (previewId && existing) controller.refreshContent()
    if (!controller) return
    const comments = Array.from(win.document.querySelectorAll("details.card-comment[data-comment-key]"))
    const unsubComments = comments.map((comment, index) => {
      const key = `cardlink.comment.${comment.dataset.commentKey}`
      let saved = commentOpenStates.get(key)
      if (saved === undefined) {
        try { saved = window.localStorage.getItem(key) } catch { /* file WebViews may not expose storage */ }
      }
      if (saved === "open" || saved === "closed") comment.open = saved === "open"
      else if (Number.isInteger(defaultExpandedComments)) comment.open = index < defaultExpandedComments
      const summary = comment.querySelector("summary")
      const onClick = () => setTimeout(() => {
        const value = comment.open ? "open" : "closed"
        commentOpenStates.set(key, value)
        try { window.localStorage.setItem(key, value) } catch { /* session memory still remembers */ }
      }, 0)
      summary?.addEventListener("click", onClick)
      return () => summary?.removeEventListener("click", onClick)
    })
    commentsCleanup.current = () => { unsubComments.forEach(unsub => unsub()); commentsCleanup.current = () => {} }
    if (existing && !fresh) return
    if (existing) controller.resetContent()
    controller.setScale(zoom / 100)
    const fit = () => { frame.style.height = Math.max(300, Math.min(520, controller.naturalHeight())) + "px" }
    if (initialAutoHeight) fit()
    if (local && initialAutoHeight) win.document.addEventListener("load", fit, true)
    const unsubscribe = controller.subscribe(value => callbacks.current.onZoom?.(Math.round(value * 100)))
    const interact = () => callbacks.current.onInteract?.()
    const click = () => frame.dispatchEvent(new CustomEvent("cardlink-preview-click", { bubbles: true }))
    win.document.addEventListener("pointerdown", interact, true)
    win.document.addEventListener("touchstart", interact, { passive: true })
    win.document.addEventListener("click", click)
    cleanupRef.current = (keep = false) => {
      if (local && initialAutoHeight) win.document.removeEventListener("load", fit, true)
      unsubscribe(); win.document.removeEventListener("pointerdown", interact, true)
      win.document.removeEventListener("touchstart", interact)
      win.document.removeEventListener("click", click)
      if (!keep) controller.destroy()
    }
  }
  if (stream) {
    const source = window.__MN_SCENE_ENABLED__ ? { src: "/pkg/web-dist/preview.html" } : {
      srcDoc: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style id="preview-styles"></style><script defer src="./preview-runtime.js"></script></head><body></body></html>'
    }
    return <iframe {...source} title={title} scrolling="auto"
      style={{ colorScheme:"light", display:previewId ? undefined : "none" }}
      onLoad={event => { streamFrame.current = event.currentTarget; begin(event.currentTarget) }} />
  }
  if (fallback === null) return <div className="empty" role="alert">预览加载失败<button onClick={() => setError(undefined)}>重试</button></div>
  if (fallback) html = fallback
  return <PreviewFrame title={title} aria-description={html?.includes("data-bound-handwriting hidden") ? "使用显示脑图手写按钮查看绑定手写" : undefined} html={html} scrolling="auto" onLoad={event => { frameRef.current = event.currentTarget; loaded() }} style={{ colorScheme: "light" }} />
}
