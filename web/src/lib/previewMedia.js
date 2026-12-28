// The host supplies complete images. Only bounded derivatives cross selections.
const thumbs = new Map()
const tileBudget = 3 * 1024 * 1024

export function previewMedia(frame, active, idle) {
  const doc = frame.contentDocument, win = frame.contentWindow
  const pages = new Map(), urls = new Map(), cancels = new Set()
  let cancelRefresh, generation = 0, drawFrame = 0

  function forget(img) {
    const url = urls.get(img)
    if (!url) return
    urls.delete(img)
    URL.revokeObjectURL(url)
    img.removeAttribute("width")
    img.removeAttribute("height")
    img.style.height = ""
    img.style.aspectRatio = ""
  }
  function authored(img) {
    return img.closest(".html-block") || img.hasAttribute("width") || img.hasAttribute("height") ||
      img.style.width || img.style.height || img.style.aspectRatio
  }
  function show(img) {
    const key = img.dataset.mediaId, thumb = thumbs.get(key)
    if (!thumb || authored(img) || img.closest('[hidden],details:not([open])')) return
    thumbs.delete(key)
    thumbs.set(key,thumb)
    const url = URL.createObjectURL(thumb.blob)
    urls.set(img,url)
    img.width = thumb.width
    img.height = thumb.height
    img.style.height = "auto"
    img.style.aspectRatio = thumb.width + "/" + thumb.height
    img.dataset.low = ""
    img.src = url
  }

  function discard(page) {
    if (!page.layer) return
    const {img,layer} = page
    img.style.clipPath = page.clip
    for (const tile of page.tiles.values()) tile.width = tile.height = 0
    page.tiles.clear()
    if (layer.contains(img)) layer.replaceWith(img)
    else layer.remove()
    page.layer = null
    page.complete = false
  }
  function reveal(page) {
    if (!page.complete) return
    page.img.style.clipPath = page.clip
    for (const tile of page.tiles.values()) tile.hidden = true
    page.complete = false
  }
  function zoom() {
    win.cancelAnimationFrame(drawFrame)
    for (const page of pages.values()) reveal(page)
  }
  function releaseTiles() {
    cancelRefresh?.()
    cancelRefresh = undefined
    win.cancelAnimationFrame(drawFrame)
    for (const page of pages.values()) discard(page)
  }
  function trim() {
    generation++
    thumbs.clear()
    resize?.disconnect()
    releaseTiles()
    pages.clear()
  }

  // Downsample only when at least four source pixels feed each display pixel.
  // Native compositing is faster at lower ratios and preserves source detail
  // when zooming. Never stretch a low-resolution background under the tiles.
  function plan(page, box, budget) {
    const {img} = page
    const scale = win.devicePixelRatio || 1
    const width = Math.ceil(box.width * scale), height = Math.ceil(box.height * scale)
    if (width*2 > img.naturalWidth || box.width > win.innerWidth || !width || !height) return
    const top = Math.max(0,Math.floor((-box.top - 180)*scale/512)*512)
    const bottom = Math.min(height,Math.ceil((win.innerHeight + 180 - box.top)*scale/512)*512)
    const pixels = (bottom-top)*width
    if (pixels <= 0 || pixels > budget) return
    return {width,height,top,bottom,pixels}
  }
  function compose(page, region, draws) {
    const {img,tiles} = page
    const {width,height,top,bottom} = region
    if (page.width !== width || page.height !== height) discard(page)
    page.width = width
    page.height = height
    if (!page.layer) {
      const layer = doc.createElement("span")
      Object.assign(layer.style,{display:"block",position:"relative",overflow:"hidden",
        borderRadius:"8px",maxWidth:"100%",width:img.parentElement.matches(".paint-note")?"100%":img.naturalWidth+"px",
        margin:"0 auto"})
      img.before(layer)
      layer.append(img)
      page.layer = layer
    }
    // Keep the live source visible until the whole replacement band is
    // ready. Clip the band out of the source so transparent ink blends once.
    for (const [y,tile] of tiles) if (y < top || y >= bottom) {
      tile.remove()
      tile.width = tile.height = 0
      tiles.delete(y)
    }
    if (page.top === top && page.bottom === bottom && page.complete) return
    page.top = top
    page.bottom = bottom
    reveal(page)
    for (let y=top; y<bottom; y+=512) {
      if (tiles.has(y)) continue
      draws.push(() => {
        if (!page.layer || !img.isConnected) return
        const h = Math.min(512,height-y)
        const tile = doc.createElement("canvas")
        tile.width = width
        tile.height = h
        try {
          const sy = img.naturalHeight/height
          tile.getContext("2d").drawImage(img,0,y*sy,img.naturalWidth,h*sy,0,0,width,h)
        } catch {
          tile.width = tile.height = 0
          discard(page)
          pages.delete(img)
          resize?.unobserve(img)
          return
        }
        tile.setAttribute("aria-hidden","true")
        Object.assign(tile.style,{position:"absolute",left:0,top:y/height*100+"%",
          width:"100%",height:h/height*100+"%",pointerEvents:"none"})
        tile.hidden = true
        tiles.set(y,tile)
        page.layer.append(tile)
      })
    }
    draws.push(() => {
      if (!page.layer || !img.isConnected) return
      const box = page.layer.getBoundingClientRect(), source = img.getBoundingClientRect()
      if (["left","top","width","height"].some(k=>Math.abs(box[k]-source[k])>0.5)) {
        discard(page)
        pages.delete(img)
        resize?.unobserve(img)
        return
      }
      const a = top/height*100+"%", b = bottom/height*100+"%"
      img.style.clipPath = "polygon(0 0,100% 0,100% "+a+",0 "+a+",0 "+b+",100% "+b+",100% 100%,0 100%)"
      for (const tile of tiles.values()) tile.hidden = false
      page.complete = true
    })
  }
  function refresh() {
    if (!pages.size || !active()) return
    // Return the outgoing pane's tiles before the incoming pane's idle work.
    // Keep the source nodes and registrations so a return needs no new read.
    if (frame.closest('[aria-hidden="true"]')) {
      releaseTiles()
      return
    }
    if (cancelRefresh) return
    win.cancelAnimationFrame(drawFrame)
    const cancel = idle(() => {
      if (cancelRefresh !== cancel) return
      cancelRefresh = undefined
      if (!active() || doc.hidden) return
      win.__mnCardPreview?.flushLayout()
      const hidden = frame.closest('[aria-hidden="true"]')
      const views = Array.from(pages, ([img, page]) => ({
        img, page, box: !hidden && !img.closest('[hidden],details:not([open])') && img.getBoundingClientRect()
      }))
      let remaining = tileBudget
      const draws = []
      for (const {img,page,box} of views) {
        if (!img.isConnected || page.layer && !page.layer.contains(img)) {
          discard(page)
          resize?.unobserve(img)
          pages.delete(img)
          continue
        }
        const region = box?.width && box.bottom > 0 && box.top < win.innerHeight && plan(page,box,remaining)
        if (!region) { discard(page); continue }
        remaining -= region.pixels
        compose(page,region,draws)
      }
      function batch() {
        if (!active() || doc.hidden) return
        if (win.__mnPreviewBusy?.()) { refresh(); return }
        const start = performance.now()
        while (draws.length) {
          draws.shift()()
          if (performance.now() - start >= 4) break
        }
        if (draws.length) drawFrame = win.requestAnimationFrame(batch)
      }
      batch()
    },0)
    cancelRefresh = cancel
  }
  function remember(img) {
    forget(img)
    const key = img.dataset.mediaId
    const width = img.naturalWidth, height = img.naturalHeight
    if (!width || !height || authored(img)) return
    if (height >= 3072 && height >= 3*width && pages.size < 4 && img.parentElement?.matches("figure") &&
        /^data:image\/(?:jpeg|png);/i.test(img.getAttribute("src")) &&
        !img.style.clipPath && win.CSS?.supports("clip-path","polygon(0 0,100% 0,0 100%)")) {
      pages.set(img,{img,clip:img.style.clipPath,tiles:new Map()})
      resize?.observe(img)
      refresh()
    }
    if (!key || thumbs.has(key) || width <= 480) return
    const version = generation
    const cancel = idle(() => {
      cancels.delete(cancel)
      if (version !== generation || !active() || !img.isConnected || img.closest('[hidden],details:not([open])')) return
      const canvas = doc.createElement("canvas")
      const ratio = Math.min(384/width,1024/height,1)
      canvas.width = Math.ceil(width*ratio)
      canvas.height = Math.ceil(height*ratio)
      try {
        canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height)
        canvas.toBlob(blob => {
          if (!blob || version !== generation || !active() || !img.isConnected || blob.size > 384*1024) return
          thumbs.set(key,{blob,width,height})
          if (thumbs.size > 8) thumbs.delete(thumbs.keys().next().value)
        })
      } catch { /* A restricted source stays a normal image. */ }
      canvas.width = canvas.height = 0
    },150)
    cancels.add(cancel)
  }
  const resize = win.ResizeObserver && new win.ResizeObserver(refresh)
  doc.addEventListener("visibilitychange",refresh)
  return {show,remember,refresh,zoom,trim,stop() {
    resize?.disconnect()
    doc.removeEventListener("visibilitychange",refresh)
    for (const cancel of cancels) cancel()
    releaseTiles()
    pages.clear()
    for (const img of urls.keys()) forget(img)
  }}
}
