import { WheelGesture, PinchGesture } from "@use-gesture/vanilla"
import kinetic from "panzoom/lib/kinetic"

/** Library-owned gestures and inertia; the adapter bounds content and isolates pen input. */
export function mountCardPreview(win: any, Panzoom: any): any {
  if (win.__mnCardPreview) return win.__mnCardPreview
  const doc = win.document, root = doc.documentElement, body = doc.body
  if (!body) return
  let card = doc.querySelector('.card')
  if (!card) {
    card = doc.createElement('div'); card.className = 'cardPreviewContent'
    card.style.padding = win.getComputedStyle?.(body).padding || '0'; body.style.padding = '0'
    while (body.firstChild) card.appendChild(body.firstChild)
    body.appendChild(card)
  }
  Object.assign(root.style, { colorScheme: 'light', overflow: 'hidden', height: '100%', touchAction: 'none' })
  Object.assign(body.style, { overflow: 'hidden', margin: '0', width: '100%', height: '100%', background: '#fff' })
  Object.assign(card.style, { boxSizing: 'border-box', position: 'relative', width: '100%', maxWidth: 'none' })
  doc.querySelector('meta[name="viewport"]')?.setAttribute?.('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no')
  // Keep Panzoom's viewport stationary while WebKit scrolls a real range.
  // The detail panel's native root scroll view is disabled by the host.
  const frame = win.frameElement
  const detail = frame?.closest?.(".cardFrame, .reviewAnswerViewport, .reviewQuestion") && card.classList.contains("card")
  let range: any, surface: any
  let scrollX = 0, scrollY = 0, suspended = false
  let pendingWheel: { image: any; distance: number; until: number } | undefined
  let forwardedWheel: any
  if (detail) {
    surface = doc.createElement("div")
    range = doc.createElement("div")
    // The element hit by Catalyst must itself have a scroll range. Clip the
    // unscaled layout box (including at 60%) without creating a second scroller.
    surface.dataset.previewScroll = ""
    Object.assign(surface.style, { overflow: "auto", overscrollBehavior: "contain", overflowAnchor: "none", width:"100%", height:"100%" })
    range.style.overflow = "hidden"
    card.before(surface)
    surface.appendChild(range)
    range.appendChild(card)
  }
  const listeners = new Set<any>(), cleanups: Array<() => void> = [], pointers = new Map<any, string>()
  let engine: any, scheduled = 0, destroyed = false, multiple = false, cancelled = false
  let initializing = false
  let rendered: { x: number; y: number; scale: number } | undefined
  let inputFrame = 0
  let queuedZoom: typeof rendered
  const inertia = kinetic(() => engine.getPan(), (x: number, y: number) => { if (!destroyed) { engine.pan(x, y); paint() } }, {
    amplitude: .342, minVelocity: 5,
    requestAnimationFrame: (fn: any) => win.requestAnimationFrame(fn), cancelAnimationFrame: (id: any) => win.cancelAnimationFrame(id)
  })
  const extra = { left: 0, right: 0, top: 0, bottom: 0 }
  function measureInk() {
    extra.left = extra.right = extra.top = extra.bottom = 0
    const ink = doc.querySelectorAll("canvas[data-node-frame],canvas[data-ink-fit],img[data-ink-fit]")
    if (!ink.length) return
    const rect = card.getBoundingClientRect()
    if (!rect.width || !card.offsetWidth) return
    const scale = rect.width / card.offsetWidth
    for (const canvas of ink) {
      const box = canvas.getBoundingClientRect()
      if (!box.width || !box.height) continue
      extra.left = Math.max(extra.left, (rect.left - box.left) / scale)
      extra.right = Math.max(extra.right, (box.right - rect.right) / scale)
      extra.top = Math.max(extra.top, (rect.top - box.top) / scale)
      extra.bottom = Math.max(extra.bottom, (box.bottom - rect.bottom) / scale)
    }
  }
  function bounded(value: number, size: number, viewport: number, scale: number, before: number, after: number) {
    const origin = size * (1 - scale) / 2, position = origin + value * scale
    const min = viewport - (size + after) * scale, max = before * scale
    return ((min >= max ? (min + max) / 2 : Math.max(min, Math.min(max, position))) - origin) / scale
  }
  let width = 0, height = 0, viewportWidth = 0, viewportHeight = 0
  function commitViewport(x: number, y: number, scale: number) {
    const w = (width + extra.left + extra.right) * scale
    const h = (height + extra.top + extra.bottom) * scale
    if (!rendered || rendered.scale !== scale) {
      range.style.width = Math.max(viewportWidth, Math.ceil(w)) + "px"
      range.style.height = Math.max(viewportHeight + 1, Math.ceil(h)) + "px"
      // Anchor the transformed card in document coordinates. Native scrolling
      // moves the pixels directly, including while the JS thread is busy.
      const left = extra.left * scale + Math.max(0, viewportWidth - w) / 2
      const top = extra.top * scale + Math.max(0, viewportHeight - h) / 2
      Panzoom.defaultOptions.setTransform(card, {
        x: (left - width * (1 - scale) / 2) / scale,
        y: (top - height * (1 - scale) / 2) / scale, scale, isSVG: false
      })
    }
    const nextLeft = Math.round(Math.max(0, (extra.left - x) * scale - width * (1 - scale) / 2))
    const nextTop = Math.round(Math.max(0, (extra.top - y) * scale - height * (1 - scale) / 2))
    if (nextLeft !== scrollX) surface.scrollLeft = scrollX = nextLeft
    if (nextTop !== scrollY) surface.scrollTop = scrollY = nextTop
  }
  function syncPan() {
    if (!surface || !rendered || suspended) return
    const left = surface.scrollLeft, top = surface.scrollTop
    if (left === scrollX && top === scrollY) return
    pendingWheel = undefined
    if (queuedZoom) {
      // A native scroll can land between wheel samples and the library frame.
      // Carry the real delta into the queued anchor before updating the DOM.
      queuedZoom.x -= (left - scrollX) / queuedZoom.scale
      queuedZoom.y -= (top - scrollY) / queuedZoom.scale
      scrollX = left; scrollY = top
      return
    }
    const scale = engine.getScale(), pan = engine.getPan()
    const x = pan.x - (left - scrollX) / scale, y = pan.y - (top - scrollY) / scale
    scrollX = left; scrollY = top
    if (x !== pan.x || y !== pan.y) engine.pan(x, y, { silent: true })
    if (initializing) engine.setOptions({ startX:x, startY:y })
    rendered = { x, y, scale }
    win.__mnPreviewActivity?.(false,true)
  }
  // Panzoom settles its transform in a later animation frame; the adapter
  // commits the new scale and anchor in the input's own frame instead.
  function applyZoom({ x, y, scale }: NonNullable<typeof rendered>) {
    const pan = engine.getPan()
    if (scale !== engine.getScale()) engine.zoom(scale, { animate: false })
    if (x !== pan.x || y !== pan.y) engine.pan(x, y)
    paint()
  }
  function flushWheelZoom() {
    if (queuedZoom) syncPan()
    const next = queuedZoom
    queuedZoom = undefined
    if (!next) return
    if (inputFrame) win.cancelAnimationFrame(inputFrame)
    inputFrame = 0
    if (next && !destroyed && !suspended) applyZoom(next)
  }
  function zoomAt(value: number, event: any, wheelInput = false) {
    pendingWheel = undefined
    if (!surface) { engine.zoomToPoint(value, event, { animate: false }); paint(); return }
    if (!wheelInput) flushWheelZoom()
    const pan = queuedZoom ?? engine.getPan(), scale = queuedZoom?.scale ?? engine.getScale()
    const next = Math.max(.6, Math.min(3, value))
    if (next === scale) return
    const dx = event.clientX - width / 2, dy = event.clientY - height / 2
    const x = bounded(pan.x + dx / next - dx / scale, width, viewportWidth, next, extra.left, extra.right)
    const y = bounded(pan.y + dy / next - dy / scale, height, viewportHeight, next, extra.top, extra.bottom)
    if (wheelInput) {
      queuedZoom = { x, y, scale: next }
      inputPaint()
      return
    }
    applyZoom({ x, y, scale: next })
  }
  function paint() {
    if (destroyed || suspended || !engine) return
    const scale = engine.getScale(), pan = engine.getPan()
    if (rendered && rendered.x === pan.x && rendered.y === pan.y && rendered.scale === scale) return
    const x = bounded(pan.x, width, viewportWidth, scale, extra.left, extra.right)
    const y = bounded(pan.y, height, viewportHeight, scale, extra.top, extra.bottom)
    if (Math.abs(x - pan.x) > .001 || Math.abs(y - pan.y) > .001) engine.pan(x, y, { silent: true })
    // Panzoom 4.6 reads startX/Y in a delayed initial pan. Preserve input
    // received in that window without holding back first-image delivery.
    if (initializing) engine.setOptions({ startX:x, startY:y })
    if (surface) commitViewport(x, y, scale)
    else Panzoom.defaultOptions.setTransform(card, { x, y, scale, isSVG: false })
    if (rendered && range) win.__mnPreviewActivity?.(rendered.scale !== scale, rendered.scale === scale)
    rendered = { x, y, scale }
  }
  function layout() {
    layoutWithOffset(0)
  }
  function layoutWithOffset(offset: number) {
    if (scheduled) win.cancelAnimationFrame(scheduled)
    scheduled = 0
    if (destroyed || suspended) return
    if (surface && rendered && !inputFrame) syncPan()
    flushWheelZoom()
    const previousWidth = width, previousHeight = height
    const oldViewportWidth = viewportWidth, oldViewportHeight = viewportHeight
    const { left, top, right, bottom } = extra
    viewportWidth = body.clientWidth || root.clientWidth || win.innerWidth
    viewportHeight = body.clientHeight || root.clientHeight || win.innerHeight
    if (surface && card.style.width !== viewportWidth + "px") card.style.width = viewportWidth + "px"
    width = card.offsetWidth
    height = card.offsetHeight
    measureInk()
    if (!offset && rendered && width === previousWidth && height === previousHeight &&
        viewportWidth === oldViewportWidth && viewportHeight === oldViewportHeight &&
        left === extra.left && top === extra.top && right === extra.right && bottom === extra.bottom) return
    // Panzoom transforms around the centre. Appending comments moves that
    // centre, so preserve the top edge of a zoomed page.
    if (range && rendered && previousHeight && (offset || height !== previousHeight && rendered.scale !== 1)) {
      engine.pan(rendered.x, rendered.y - offset + (previousHeight - height) * (1 - rendered.scale) / (2 * rendered.scale), { silent:true })
    }
    rendered = undefined; paint()
    applyPendingWheel()
  }
  function visibleImage(image: any) {
    return card.contains(image) && !image.closest('details:not([open]),[hidden]') &&
      !doc.hidden && frame.isConnected && frame.getClientRects().length &&
      !frame.closest('[aria-hidden="true"],[hidden]')
  }
  // Remember only cancelled input on the current stream node. Reporting
  // activity here would delay the stream's assignment of the image URL.
  function deferWheel(distance: number) {
    if (surface.scrollTop || scrollY || pointers.size || gestureStart || !(distance > 0)) return
    const now = win.performance.now()
    if (!pendingWheel || now > pendingWheel.until || !visibleImage(pendingWheel.image)) {
      pendingWheel = undefined
      for (const image of card.querySelectorAll('img[data-preview-image]')) {
        if (!image.naturalWidth && visibleImage(image)) {
          pendingWheel = { image, distance, until: now + 300 }
          return
        }
      }
    } else {
      // Keep the full first sample, but bound a burst to one viewport.
      pendingWheel.distance += Math.min(distance, Math.max(0, viewportHeight - pendingWheel.distance))
    }
  }
  function applyPendingWheel() {
    const pending = pendingWheel
    if (!pending) return
    pendingWheel = undefined
    if (win.performance.now() > pending.until || surface.scrollTop || scrollY || !visibleImage(pending.image)) return
    const available = surface.scrollHeight - surface.clientHeight
    if (!pending.image.naturalWidth) {
      if (available <= 1) pendingWheel = pending
      return
    }
    if (available <= 1) return
    surface.scrollTop = Math.min(available, pending.distance)
    syncPan()
  }
  function schedule() {
    if (destroyed || suspended || scheduled) return
    // Keep the scroll range current even during a continuous gesture.
    scheduled = win.requestAnimationFrame(layout)
  }
  function listen(target: any, names: string, handler: any, options?: any) {
    names.split(' ').forEach(name => {
      target.addEventListener(name, handler, options); cleanups.push(() => target.removeEventListener(name, handler, options))
    })
  }
  engine = Panzoom(card, { minScale: .6, maxScale: 3, step: .75, canvas: true, pinchAndPan: false,
    noBind: true, animate: false, touchAction: 'none', setTransform: () => { if (!inputFrame) paint() },
    exclude: range ? [] : Array.from(doc.querySelectorAll('a,button,input,select,textarea,summary')) })
  if (range && engine.setOptions) {
    initializing = true
    const ready = win.setTimeout(() => {
      initializing = false
      engine.setOptions({ startX:0, startY:0 })
    }, 0)
    cleanups.push(() => win.clearTimeout(ready))
  }
  // Detail touch uses the same bounded transform as wheel and pen. Read the
  // anchors before and after each move so adding/removing fingers never pans.
  const fingers = new Map<number, { clientX: number; clientY: number }>()
  function focus() {
    const [a, b = a] = fingers.values()
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }
  }
  function updateFingers(event: any) {
    if (event.touches) {
      fingers.clear()
      for (const touch of event.touches) fingers.set(touch.identifier, touch)
    } else fingers.set(event.pointerId, event)
  }
  function inputPaint() {
    if (!surface) { paint(); return }
    if (inputFrame) return
    win.__mnPreviewActivity?.()
    inputFrame = win.requestAnimationFrame(() => { inputFrame = 0; if (queuedZoom) flushWheelZoom(); else paint() })
  }
  function moveFingers(event: any) {
    const before = focus()
    updateFingers(event)
    if (!fingers.size || fingers.size > 2) return
    const after = focus()
    const scale = engine.getScale(), pan = engine.getPan()
    if (before.distance && after.distance && before.distance !== after.distance) {
      engine.zoom(scale * after.distance / before.distance, { animate: false })
    }
    // Panzoom translates in unscaled units about the card centre.
    const next = engine.getScale()
    const x = pan.x + (after.x - width / 2) / next - (before.x - width / 2) / scale
    const y = pan.y + (after.y - height / 2) / next - (before.y - height / 2) / scale
    if (x !== pan.x || y !== pan.y) engine.pan(x, y)
    inputPaint()
  }
  function cancelPointers() {
    fingers.clear()
    cancelled = true
    for (const pointerId of pointers.keys()) engine.handleUp({ pointerId, type: 'pointercancel' })
    pointers.clear(); inertia.cancel()
  }
  listen(body, engine.eventNames.down, (event: any) => {
    pendingWheel = undefined
    flushWheelZoom()
    if (event.target?.closest?.('a,button,input,select,textarea,summary')) return
    const kind = event.pointerType || (event.pointerId != null || event.touches ? 'touch' : 'mouse')
    if (kind === 'pen') cancelPointers()
    else if ([...pointers.values()].some(value => value !== kind)) return
    inertia.cancel()
    if (!pointers.size) { multiple = false; cancelled = false }
    win.__mnPreviewActivity?.()
    pointers.set(event.pointerId ?? 'mouse', kind)
    if (pointers.size > 1 || event.touches?.length > 1) multiple = true
    if (detail && kind === 'touch') {
      updateFingers(event)
      if (fingers.size === 1) inertia.start()
      if (event.touches) event.preventDefault()
    } else engine.handleDown(event)
    if (event.pointerId != null) {
      try { body.setPointerCapture?.(event.pointerId) } catch { /* Synthetic or ended pointer. */ }
    }
  })
  listen(doc, engine.eventNames.move, (event: any) => {
    if (!pointers.has(event.pointerId ?? 'mouse')) return
    if (event.pointerType === 'pen' && event.buttons === 0 && event.pressure === 0) { cancelPointers(); return }
    if (fingers.size) { moveFingers(event); return }
    engine.handleMove(event)
    inputPaint()
  }, { passive: true })
  listen(doc, engine.eventNames.up + ' lostpointercapture', (event: any) => {
    if (!pointers.has(event.pointerId ?? 'mouse')) return
    cancelled = /cancel|leave|lostpointercapture/.test(event.type)
    if (!event.touches?.length) pointers.delete(event.pointerId ?? 'mouse')
    if (fingers.size) {
      if (event.touches) updateFingers(event)
      else fingers.delete(event.pointerId)
      if (fingers.size === 1) inertia.start()
      else if (!fingers.size) finishPan()
      return
    }
    engine.handleUp(event)
    if (cancelled) inertia.cancel()
  }, { passive: true })
  listen(card, 'panzoomstart', () => { if (!multiple) inertia.start() })
  function finishPan() {
    if (!cancelled && !win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) inertia.stop()
    else inertia.cancel()
  }
  listen(card, 'panzoomend', () => multiple ? inertia.cancel() : finishPan())
  const announce = () => { if (!destroyed) listeners.forEach(listener => listener(engine.getScale())) }
  listen(card, 'panzoomend panzoomzoom', announce)
  const capture = { passive: false, capture: true }
  // WebKit trackpads may deliver gesture events instead of Ctrl+wheel.
  let gestureStart = 0
  function trackPinch(event: any) {
    pendingWheel = undefined
    event.preventDefault()
    if (event.type === 'gestureend') { gestureStart = 0; return }
    if (fingers.size || pointers.size > 1 || [...pointers.values()].includes("pen")) { gestureStart = 0; return }
    if (event.type === 'gesturestart') { flushWheelZoom(); inertia.cancel(); gestureStart = engine.getScale(); return }
    if (!gestureStart || !(event.scale > 0)) return
    zoomAt(gestureStart * event.scale, {
      clientX: event.clientX ?? win.innerWidth / 2, clientY: event.clientY ?? win.innerHeight / 2
    }, true)
  }
  // Keep touchscreen pinch in the pen-filtered pointer stream.
  if (detail && win.GestureEvent && !("ontouchstart" in win)) {
    const pinch = new PinchGesture(win, ({ event }) => trackPinch(event),
      { pinchOnWheel: false, eventOptions: capture })
    cleanups.push(() => pinch.destroy())
  } else listen(win, "gesturestart gesturechange gestureend", trackPinch, capture)
  let ctrl = false, meta = false
  function resetInput() {
    pendingWheel = undefined
    if (inputFrame) win.cancelAnimationFrame(inputFrame)
    inputFrame = 0
    queuedZoom = undefined
    ctrl = meta = false
    gestureStart = 0
    cancelPointers()
  }
  function modifier(event: { type: string; key: string }) {
    if (suspended || destroyed) return
    const down = event.type === "keydown"
    if (event.key === "Control") ctrl = down
    if (event.key === "Meta") meta = down
  }
  for (const target of detail ? [win, frame.ownerDocument.defaultView] : [win]) {
    if (detail) listen(target, "keydown keyup", modifier, true)
    listen(target, "blur pagehide", resetInput)
    listen(target.document, "visibilitychange", resetInput)
  }
  function wheel(event: any, delta?: number[]) {
    if (suspended || destroyed) return
    const modified = event.ctrlKey || event.metaKey || ctrl || meta
    const downward = !modified && !event.shiftKey && !event.deltaX && event.deltaY > 0
    if (!downward) pendingWheel = undefined
    if (!modified) flushWheelZoom()
    // The first wheel can precede both load and ResizeObserver.
    const atEnd = scrollY + viewportHeight + Math.max(0,delta?.[1] ?? event.deltaY) >= height * engine.getScale()
    if (surface && !queuedZoom && (scheduled || (!modified && atEnd && card.offsetHeight !== height))) layout()
    if (surface && !modified && (event.isTrusted || event === forwardedWheel)) {
      // Catalyst requires a nonzero range even for a centered short card.
      if ((height + extra.top + extra.bottom) * engine.getScale() <= viewportHeight &&
          !event.deltaX && !event.shiftKey) {
        event.preventDefault()
        if (downward && event.defaultPrevented) deferWheel(delta?.[1] ?? event.deltaY)
        return
      }
      if (event.isTrusted) {
        inertia.cancel()
        win.__mnPreviewActivity?.(false,true)
        return
      }
    }
    event.preventDefault(); inertia.cancel()
    if (modified) {
      if (!event.buttons && pointers.size && [...pointers.values()].every(kind => kind === "mouse")) cancelPointers()
      if (gestureStart || pointers.size) return
      if (delta) {
        const distance = Math.max(-120, Math.min(120, delta[1] || delta[0]))
        if (!queuedZoom) syncPan()
        zoomAt((queuedZoom?.scale ?? engine.getScale()) * Math.exp(-distance * .0025), event, true)
      } else { engine.zoomWithWheel(event, { step: .3 }); paint() }
      return
    }
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? win.innerHeight : 1
    const [dx, dy] = delta ?? [(event.deltaX || 0) * unit, (event.deltaY || 0) * unit]
    const horizontal = event.shiftKey && !dx
    const pan = engine.getPan(), step = 1 / engine.getScale()
    engine.pan(pan.x - (horizontal ? dy : dx) * step, pan.y - (horizontal ? 0 : dy) * step)
    paint()
  }
  if (!range) listen(win, "wheel", wheel, capture)
  if (range) {
    // WheelGesture normalizes line/pixel deltas. Its trailing idle event must not pan twice.
    const wheels = new WheelGesture(win, ({ event, delta, last }) => {
      if (!last) wheel(event, delta)
    }, { eventOptions: capture })
    cleanups.push(() => wheels.destroy())
    listen(surface, "scroll", () => syncPan(), { passive: true })
    // Some hosts target the iframe element rather than its content window.
    listen(frame, "wheel", (event: any) => {
      event.preventDefault()
      const box = frame.getBoundingClientRect()
      const forwarded = new win.WheelEvent("wheel", { cancelable: true,
        clientX: event.clientX - box.left, clientY: event.clientY - box.top,
        deltaMode: event.deltaMode, deltaX: event.deltaX, deltaY: event.deltaY,
        ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey })
      if (event.isTrusted && event.defaultPrevented) forwardedWheel = forwarded
      try { win.dispatchEvent(forwarded) } finally { forwardedWheel = undefined }
    }, capture)
  }
  let toggle: any
  function bindHandwriting() {
    toggle?.remove()
    const handwriting = doc.querySelector('[data-bound-handwriting]:not([data-bound-handwriting="always"])')
    if (handwriting) {
      toggle = doc.createElement('button'); toggle.type = 'button'
      const update = () => {
        toggle.textContent = handwriting.hidden ? '显示脑图手写' : '隐藏脑图手写'; toggle.setAttribute('aria-expanded', String(!handwriting.hidden))
      }
      toggle.onclick = () => { handwriting.hidden = !handwriting.hidden; update(); layout() }
      update(); handwriting.before(toggle)
    }
  }
  bindHandwriting()
  listen(win, 'resize', schedule); listen(doc, 'load toggle', schedule, true)
  // ResizeObserver already batches size changes before paint. Waiting for
  // another iframe frame here can expose the new image with a 1px range.
  const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(layout) : null
  observer?.observe(card)
  if (range) observer?.observe(body)
  if (observer) for (const canvas of doc.querySelectorAll("canvas[data-node-frame],canvas[data-ink-fit],img[data-ink-fit]")) observer.observe(canvas)
  const controller = {
    suspend() { suspended = true; resetInput(); observer?.disconnect() },
    resetContent() {
      suspended = false; resetInput(); engine.reset({ animate:false, silent:true, startX:0, startY:0 })
      rendered = undefined; layout()
    },
    refreshContent() {
      suspended = false
      bindHandwriting()
      observer?.disconnect()
      observer?.observe(card)
      if (range) observer?.observe(body)
      if (observer) for (const canvas of doc.querySelectorAll("canvas[data-node-frame],canvas[data-ink-fit],img[data-ink-fit]")) observer.observe(canvas)
      schedule()
    },
    getScale: () => queuedZoom?.scale ?? engine.getScale(),
    flushLayout() { if (scheduled) layout() },
    resizeInk(canvas: { getBoundingClientRect(): { top: number; height: number } }, resize: () => void) {
      if (!surface || !rendered || !scrollY) return resize()
      const before = canvas.getBoundingClientRect()
      // Preserve the reading position when a preceding placeholder expands.
      if (before.top + before.height / 2 > 0) return resize()
      // A container's minimum height may absorb some or all of the change.
      const oldHeight = card.offsetHeight
      resize()
      const delta = card.offsetHeight - oldHeight
      if (delta) layoutWithOffset(delta)
    },
    setScale(value: number) {
      flushWheelZoom()
      const requested = Math.max(.6, Math.min(3, Number(value) || 1))
      if (Math.round(requested * 100) === Math.round(engine.getScale() * 100)) return
      inertia.cancel(); zoomAt(requested, { clientX: win.innerWidth / 2, clientY: win.innerHeight / 2 })
    },
    naturalHeight: () => card.scrollHeight,
    subscribe(listener: any) { listeners.add(listener); return () => listeners.delete(listener) },
    destroy() {
      destroyed = true; resetInput(); cleanups.forEach(cleanup => cleanup())
      engine.destroy(); observer?.disconnect(); win.cancelAnimationFrame(scheduled); toggle?.remove(); listeners.clear()
      if (surface?.isConnected) surface.replaceWith(card)
      if (win.__mnCardPreview === controller) delete win.__mnCardPreview
    }
  }
  win.__mnCardPreview = controller; layout(); return controller
}
