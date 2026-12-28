import React from "react"
import { flushSync } from "react-dom"
import "./motion.css"

const easing = "cubic-bezier(.22,.8,.25,1)"
const running = new Map()
let transition, clearPage, quietUntil = 0
const outgoing = new Map()
function enabled() {
  return typeof document !== "undefined" && document.documentElement.animate &&
    !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches && Date.now() > quietUntil
}

function play(node, frames, duration = 180) {
  if (!node || !enabled()) return
  const previous = running.get(node)
  if (previous && previous.playState !== "idle") {
    const live = getComputedStyle(node)
    if ("transform" in frames[0]) frames[0].transform = live.transform
    if ("opacity" in frames[0]) frames[0].opacity = live.opacity
    previous.cancel()
  }
  const animation = node.animate(frames, { duration, easing })
  running.set(node, animation)
  const done = () => { if (running.get(node) === animation) running.delete(node) }
  animation.onfinish = animation.oncancel = done
  return animation
}

function settle() {
  quietUntil = Date.now() + 160
  transition?.skipTransition()
  running.forEach(animation => animation.cancel())
}
if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("resize", settle)
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.addEventListener?.("change", settle)
  document.addEventListener("pointerdown", event => {
    if (event.target.closest?.(".sceneResizeGrip, .topBar") && !event.target.closest("button[data-tab]")) settle()
  }, true)
}

const pageSelector = ".overviewPage,.mistakeWorkspace,.reviewPage,.settingsPaged,.exportPage,.ocrReference,.agentPanel,.agentSettings"
const scrollSelector = ".mistakeSidebar,.detailStage,.settingsPaged,.settingsGroups,.overviewPage,.reviewPage"
const order = ["overview", "mistakes", "review", "ai", "settings"]

function interruptPage() {
  if (transition) {
    transition.skipTransition()
    clearPage()
  }
  outgoing.forEach(animation => animation.cancel())
  running.forEach((animation, node) => { if (node.matches(pageSelector)) animation.cancel() })
}

function rememberScroll(main, from, to, memory) {
  const positions = memory.current
  const containers = () => [main, ...main.querySelectorAll(scrollSelector)]
  const pageKey = name => name + ":" + (main.querySelector(".ocrReference,.agentSettings")?.classList[0] || "root")
  if (from) positions.set(pageKey(from), containers().map(node => node.scrollTop))
  return () => {
    const saved = positions.get(pageKey(to))
    if (saved) containers().forEach((node, i) => { node.scrollTop = saved[i] || 0 })
  }
}

// Commit the live navigation first. A new intent replaces the scheduled mount,
// including when the user immediately returns to the original tab.
export function useTabMotion(mainRef, tab, memory, select) {
  const [pending, setPending] = React.useState(null)
  const arrival = React.useRef(null)
  React.useLayoutEffect(() => {
    if (!pending) {
      const trip = arrival.current
      arrival.current = null
      if (!trip || trip.to !== tab) return
      trip.restore()
      const page = mainRef.current.querySelector(pageSelector)
      play(page, [{ opacity: .2, transform: `translateX(${trip.x}px)` }, { opacity: 1, transform: "none" }], 230)
      return
    }
    let timer
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        arrival.current = pending
        select(pending.to)
        setPending(null)
      }, 0)
    })
    return () => { cancelAnimationFrame(frame); clearTimeout(timer) }
  }, [pending, tab])
  function switchTab(to) {
    interruptPage()
    if (!pending && to === tab) return select(to)
    const from = pending?.to || tab
    const restore = rememberScroll(mainRef.current, pending ? null : tab, to, memory)
    setPending({ to, restore, x: order.indexOf(to) < order.indexOf(from) ? -20 : 20 })
  }
  return [pending?.to, switchTab]
}

// Keep shared-title jumps and hierarchical push/pop transitions.
export function navigate(main, from, to, update, memory, mode, source) {
  interruptPage()
  if (!main || (from === to && !mode)) return update()
  const oldPage = main.querySelector(pageSelector)
  const restore = rememberScroll(main, from, to, memory)
  const enter = () => {
    flushSync(update)
    if (!source && mode !== "reset" && mode !== "push") restore()
    return main.querySelector(pageSelector)
  }
  if (!enabled() || !oldPage) return enter()
  const direction = (mode !== "reset" && mode) || (order.indexOf(to) < order.indexOf(from) ? "back" : "next")
  const destination = () => main.querySelector(to === "review" ? ".jumpHighlighted .dueReviewSummary strong, [data-motion-focus] .dueReviewSummary strong" : ".preview-detail-title-row h2")
  if (!document.startViewTransition || running.has(oldPage)) {
    const start = source?.getBoundingClientRect()
    const page = enter()
    const title = start && destination()
    if (title) {
      const end = title.getBoundingClientRect()
      play(title, [{ transform: `translate(${start.left-end.left}px,${start.top-end.top}px)` }, { transform: "none" }], 270)
    }
    const x = { next: 20, back: -20, pop: -24, push: 48 }[direction]
    play(page, [{ opacity: 0, transform: `translateX(${x}px)` }, { opacity: 1, transform: "none" }], mode ? 280 : 230)
    return
  }

  const root = document.documentElement
  root.dataset.motionPage = direction
  oldPage.style.viewTransitionName = "cl-page"
  if (source) source.style.viewTransitionName = "cl-title"
  let page, title
  const current = document.startViewTransition(() => {
    if (transition !== current) return
    page = enter()
    if (page) page.style.viewTransitionName = "cl-page"
    title = source && destination()
    if (title) title.style.viewTransitionName = "cl-title"
  })
  transition = current
  current.ready.catch(() => {})
  clearPage = () => {
    if (transition !== current) return
    transition = clearPage = null
    delete root.dataset.motionPage
    for (const node of [oldPage, page, source, title]) if (node) node.style.viewTransitionName = ""
  }
  current.finished.then(clearPage, clearPage)
}

export class NavIndicator extends React.PureComponent {
  ref = React.createRef()
  getSnapshotBeforeUpdate(previous) {
    return previous.tab !== this.props.tab && enabled() ? this.ref.current.getBoundingClientRect() : null
  }
  componentDidUpdate(previous, state, start) {
    const node = this.ref.current
    running.get(node)?.cancel()
    if (!start) return
    const end = node.getBoundingClientRect()
    const dx = start.left - end.left
    if (!end.width || !dx) return
    const frame = (x, width) => ({ transform: `translateX(${this.props.left+x}px) scaleX(${width/end.width})` })
    play(node, [frame(dx, start.width), frame(dx*.28, end.width + Math.min(24, Math.abs(dx)*.2)), frame(0, end.width)], 280)
  }
  render() {
    return <span ref={this.ref} className="topNavSlider" aria-hidden="true" style={{ width: this.props.width, transformOrigin: "left", transform: `translateX(${this.props.left}px)` }} />
  }
}

// Read old geometry immediately before React changes the DOM, never during scrolling.
function measure(selector) {
  const result = new Map()
  for (const node of document.querySelectorAll(selector)) {
    if (node.closest("[data-motion-copy]")) continue
    const rect = node.getBoundingClientRect()
    if (!rect.width || rect.bottom < 0 || rect.top > window.innerHeight) continue
    const row = node.closest("[data-motion-id],[data-review-id]")
    const key = (row?.dataset.motionId || row?.dataset.reviewId || "") + "/" + node.classList[0]
    result.set(key, { node, rect, opacity: running.has(node) ? Number(getComputedStyle(node).opacity) : 1 })
  }
  return result
}

function menuOrigin(node, rect) {
  const trigger = document.querySelector(`[aria-controls="${node.id}"]`)?.getBoundingClientRect()
  return trigger ? `${trigger.left + trigger.width/2 - rect.left}px ${trigger.top + trigger.height/2 - rect.top}px` : "right top"
}

const menus = ".reviewFilterDropdown,.reviewSortDropdown"
function reveal(node, rect, key) {
  const previous = outgoing.get(key)
  const pending = previous && getComputedStyle(previous.effect.target)
  const opacity = pending ? Number(pending.opacity) : 0
  previous?.cancel()
  const menu = node.matches(menus)
  const small = node.matches(".batchCheckControl") ? "translateX(-10px)" : "translateY(-7px)"
  const frames = [{ opacity, transform: menu ? `scale(${.84 + .16*opacity})` : small }, { opacity: 1, transform: "none" }]
  if (menu) node.style.transformOrigin = menuOrigin(node, rect)
  play(node, frames, 180)
}

// Outgoing rows are inert visual copies. Never reattach a preview frame or duplicate its document.
function leave({ node, rect, opacity }, key) {
  if (!node.matches(menus + ",.mistakeItem,.reviewSourceRow,.batchBar,.mistakeSearchScopes,.reviewHistory,.dueAnswer,.reviewQuestion,.batchCheckControl")) return
  const copy = node.cloneNode(true)
  copy.querySelectorAll("iframe,video,canvas,script,[srcdoc]").forEach(child => child.remove())
  copy.removeAttribute("id")
  copy.querySelectorAll("[id]").forEach(child => child.removeAttribute("id"))
  const layer = document.createElement("div")
  layer.dataset.motionCopy = ""
  layer.setAttribute("inert", "")
  layer.setAttribute("aria-hidden", "true")
  if (node.matches(menus)) layer.className = "reviewToolbar"
  if (node.matches(".batchBar")) layer.className = "mistakeListHeader"
  Object.assign(layer.style, { position: "fixed", left: rect.left+"px", top: rect.top+"px", width: rect.width+"px", height: rect.height+"px", pointerEvents: "none", zIndex: "1100", padding: "0", margin: "0", background: "none", transform: "none" })
  Object.assign(copy.style, { position: "relative", inset: "auto", margin: "0", width: "100%", height: "100%", overflow: "hidden", boxSizing: "border-box" })
  layer.append(copy)
  document.body.append(layer)
  if (node.matches(menus)) layer.style.transformOrigin = node.style.transformOrigin || menuOrigin(node, rect)
  const animation = play(layer, [{ opacity }, { opacity: 0, transform: node.matches(menus) ? "scale(.84)" : "translateY(-6px)" }], 130)
  if (!animation) return layer.remove()
  outgoing.set(key, animation)
  const remove = () => {
    if (outgoing.get(key) === animation) outgoing.delete(key)
    layer.remove()
  }
  animation.finished.then(remove, remove)
}

export class MotionGroup extends React.Component {
  getSnapshotBeforeUpdate(previous) {
    if (!enabled() || this.props.watch.every((v,i) => v === previous.watch[i])) return null
    return measure(this.props.selector)
  }
  componentDidUpdate(previous, state, before) {
    if (!before) return
    // Cancel after recording the live position so rapid reversals start at the visible frame.
    for (const { node } of before.values()) {
      if (node.isConnected && node.matches(".mistakeItem,.mistakeItemBody,.dueReviewItem,.reviewSourceRow,.dueReviewActions")) running.get(node)?.cancel()
    }
    const after = measure(this.props.selector)
    for (const [key, { node, rect }] of after) {
      const old = before.get(key)
      if (!old) {
        if (!node.matches(".mistakeItemBody")) reveal(node, rect, key)
        continue
      }
      const dx = old.rect.left - rect.left
      const parent = node.parentElement?.closest("[data-review-id],.mistakeItem")
      const parentKey = parent && (parent.dataset.motionId || parent.dataset.reviewId) + "/" + parent.classList[0]
      const parentDelta = before.has(parentKey) && after.has(parentKey) ? before.get(parentKey).rect.top - after.get(parentKey).rect.top : 0
      const dy = old.rect.top - rect.top - parentDelta
      if (Math.abs(dx) + Math.abs(dy) < 1) continue
      play(node, [{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], 205)
    }
    for (const [key, item] of before) {
      if (after.has(key) || item.node.isConnected) continue
      // Removed cards leave as a single unit, without copies of their expanded sections.
      const parent = item.node.closest("[data-review-id]")
      if (!parent || parent.isConnected) leave(item, key)
    }
  }
  render() { return this.props.children }
}

export function useContentMotion(value, selector) {
  const last = React.useRef(value)
  React.useLayoutEffect(() => {
    if (last.current === value) return
    const direction = typeof value === "number" && value < last.current ? -1 : 1
    last.current = value
    if (!enabled() || value == null || transition) return
    const node = document.querySelector(selector)
    play(node, [{ opacity: .2, transform: `translateX(${direction*12}px)` }, { opacity: 1, transform: "none" }], 190)
  }, [value, selector])
}

// Only retain small UI values. Rendered frames and fetched question data belong to their page.
export const PageMemory = React.createContext(null)
export function usePageState(key, initial) {
  const memory = React.useContext(PageMemory)
  const [value, setValue] = React.useState(() => memory?.has(key) ? memory.get(key) : initial)
  React.useLayoutEffect(() => { memory?.set(key, value) }, [key, value, memory])
  return [value, setValue]
}

export function RollingNumber({ value }) {
  const ref = React.useRef(null)
  const previous = React.useRef(value)
  React.useLayoutEffect(() => {
    const old = previous.current
    previous.current = value
    if (old === value || !enabled() || !Number.isFinite(old) || !Number.isFinite(value)) return
    const y = value > old ? "65%" : "-65%"
    play(ref.current, [{ transform: `translateY(${y})`, opacity: .2 }, { transform: "none", opacity: 1 }], 180)
  }, [value])
  return <span className="motionNumber" ref={ref}>{value}</span>
}

export function completeRow(rect, label) {
  if (!enabled()) return
  const surface = document.createElement("div")
  surface.className = "motionCompletedCard"
  Object.assign(surface.style, { left: rect.left+"px", top: rect.top+"px", width: rect.width+"px", height: rect.height+"px" })
  document.body.append(surface)
  const collapse = play(surface, [
    { opacity: .9, transform: "scale(1)" },
    { opacity: 0, transform: "scale(.92,.12)" }
  ], 190)
  const clear = () => surface.remove()
  if (collapse) collapse.finished.then(clear, clear)
  else clear()
  const chip = document.createElement("div")
  chip.className = "motionComplete"
  chip.setAttribute("role", "status")
  chip.textContent = "✓ " + label
  Object.assign(chip.style, { left: rect.left + rect.width / 2 + "px", top: Math.max(60, rect.top + 10) + "px" })
  document.body.append(chip)
  const animation = play(chip, [
    { opacity: 0, transform: "translate(-50%,6px) scale(.92)" },
    { opacity: 1, transform: "translate(-50%,0)", offset: .25 },
    { opacity: 1, transform: "translate(-50%,0)", offset: .72 },
    { opacity: 0, transform: "translate(-50%,-10px)" }
  ], 550)
  if (animation) animation.finished.then(() => chip.remove(), () => chip.remove())
  else chip.remove()
}

export function useSelectionMotion(list, id) {
  const last = React.useRef(id)
  React.useLayoutEffect(() => {
    const from = last.current
    last.current = id
    if (!from || !id || !enabled() || !list.current) return
    const rows = [...list.current.querySelectorAll(".mistakeItem")]
    const start = rows.find(row => row.dataset.motionId === from)
    const target = rows.find(row => row.dataset.motionId === id)
    if (!start || !target) return
    const marker = list.current.querySelector(".motionSelection")
    const rect = target.getBoundingClientRect()
    const dy = start.getBoundingClientRect().top - rect.top
    if (!marker || Math.abs(dy) > list.current.parentElement.clientHeight) return
    const bounds = list.current.getBoundingClientRect()
    const active = running.get(marker)
    const origin = active ? marker.getBoundingClientRect().top - rect.top : dy
    active?.cancel()
    marker.style.top = rect.top - bounds.top + "px"
    marker.style.left = rect.left - bounds.left + "px"
    marker.style.width = rect.width + "px"
    marker.style.height = rect.height + "px"
    list.current.classList.add("selectionMoving")
    const animation = play(marker, [{ transform: `translateY(${origin}px)` }, { transform: "none" }], 195)
    const root = list.current
    const finish = () => { if (!running.has(marker) || running.get(marker) === animation) root.classList.remove("selectionMoving") }
    animation?.finished.then(finish, finish)
  }, [list, id])
}

// Read the real dock bounds, including interrupted transitions. Its layout is already final.
export class DockMotion extends React.Component {
  getSnapshotBeforeUpdate(previous) {
    if (previous.width === this.props.width && previous.height === this.props.height && previous.dragging === this.props.dragging) return false
    const dock = this.props.control.current
    if (!dock || !enabled() || this.props.dragging || this.props.collapsed || dock.classList.contains("dragging")) return null
    return dock.getBoundingClientRect()
  }
  componentDidUpdate(previous, state, old) {
    if (old === false) return
    const dock = this.props.control.current
    if (!old || !old.width || !dock || previous.collapsed) {
      running.get(dock)?.cancel()
      return
    }
    running.get(dock)?.cancel()
    const end = dock.getBoundingClientRect()
    if (!end.width || !end.height || Math.abs(old.width - end.width) + Math.abs(old.height - end.height) < 1) return
    const dx = old.left - end.left + (old.width-end.width)/2
    const dy = old.top - end.top + (old.height-end.height)/2
    play(dock, [{ transform: `translate(${dx}px,${dy}px) scale(${old.width/end.width},${old.height/end.height})` }, { transform: "none" }], 210)
  }
  render() { return this.props.children }
}

export function BackEdge({ onBack }) {
  const gesture = React.useRef(null)
  function begin(event) {
    if (event.button !== 0 || !event.isPrimary || transition) return
    const page = event.currentTarget.parentElement.querySelector(pageSelector)
    if (!page) return
    running.get(page)?.cancel()
    event.currentTarget.setPointerCapture(event.pointerId)
    gesture.current = { page, id: event.pointerId, start: event.clientX, last: event.clientX, time: event.timeStamp, speed: 0, distance: 0 }
  }
  function move(event) {
    const g = gesture.current
    if (!g || g.id !== event.pointerId) return
    const delta = event.timeStamp - g.time
    if (delta > 0) g.speed = (event.clientX - g.last) / delta
    g.last = event.clientX
    g.time = event.timeStamp
    g.distance = Math.max(0, event.clientX - g.start)
    if (enabled()) g.page.style.transform = `translateX(${g.distance}px)`
  }
  function end(event) {
    const g = gesture.current
    if (!g || g.id !== event.pointerId) return
    gesture.current = null
    const fling = g.distance > 32 && g.speed > .55 && event.timeStamp - g.time < 100
    if (event.type === "pointerup" && (fling || g.distance > Math.min(155, g.page.clientWidth*.28))) {
      onBack()
      return
    }
    const transform = g.page.style.transform
    g.page.style.transform = ""
    if (transform) play(g.page, [{ transform }, { transform: "none" }], 180)
  }
  return <div aria-hidden="true" className="motionBackEdge" onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />
}
