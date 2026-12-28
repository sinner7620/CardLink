import type { Stroke } from "./pkdrawing-core"

type Box = [number, number, number, number]
type Region = { source: Box; target: Box }

// Keep the horizontal scale common across the entire layer. Interpolate the
// vertical gaps too, so a stroke spanning two blocks remains continuous.
export function mapInk(strokes: Stroke[], origin: number[], frame: number[], width: number, height: number, regions: Region[]) {
  const [, , fw, fh] = frame
  const knots = [[0, 0]]
  const valid = regions.filter(({ source: [x,y,w,h], target: [,top,,size] }) =>
    x >= 0 && w > 0 && x+w <= fw+1 && y >= 0 && h > 0 && y+h <= fh+1 && top >= 0 && size > 0)
  const widest = valid.reduce<Region | undefined>((best, item) =>
    !best || item.source[2] > best.source[2] ||
    (item.source[2] === best.source[2] && item.target[2] > best.target[2]) ? item : best, undefined)
  const sx = widest ? widest.target[2] / widest.source[2] : width / fw
  const dx = widest ? widest.target[0] - widest.source[0] * sx : 0
  for (const { source: [,y,,h], target: [,top,,size] } of valid.sort((a,b) => a.source[1]-b.source[1])) {
    const [last, previous] = knots[knots.length - 1]
    if (y < last || top < previous || top + size > height + 1) continue
    if (y > last) knots.push([y, top])
    knots.push([y+h, top+size])
  }
  if (knots[knots.length - 1][0] < fh) knots.push([fh,height])
  function mapY(y: number) {
    let lo = 0, hi = knots.length - 1
    if (y < 0) return y * sx
    if (y > knots[hi][0]) return knots[hi][1] + (y - knots[hi][0]) * sx
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (knots[mid][0] < y) lo = mid
      else hi = mid
    }
    const [a, top] = knots[lo], [b, bottom] = knots[hi]
    return top + (y-a) * (bottom-top) / (b-a)
  }
  return strokes.map(({ color, points, transform: [a,b,c,d,tx,ty] }): Stroke => ({
    color, transform: [1,0,0,1,0,0],
    points: points.map(p => ({
      x: dx + (a*p.x + c*p.y + (tx-origin[0])) * sx,
      y: mapY(b*p.x + d*p.y + (ty-origin[1])),
      width: Math.hypot(a*p.width, c*p.height) * sx,
      height: Math.hypot(b*p.width, d*p.height) * sx
    }))
  }))
}

export function observeMapInk(canvas: any, ss: Stroke[], origin: number[], frame: number[], draw: (mapped: Stroke[]) => void) {
  const body = canvas.closest(".bound-node").querySelector(".bound-body")
  const areas = JSON.parse(canvas.getAttribute("data-ink-areas") || "{}")
  const children = Array.from<any>(body.children)
  const comments = children.filter(el => el.matches("details.card-comment"))
  const title = children[0], excerpt = children[1]
  let previous = ""
  function layout() {
    const width = body.clientWidth, height = body.clientHeight
    if (!width || !height) return
    const regions: Region[] = []
    // offset* stays in CSS layout coordinates under pan/zoom. The body is
    // positioned, and excludes the handwriting control and child cards.
    function add(source: Box | undefined, el: any) {
      if (!source || !el?.offsetWidth || !el.offsetHeight) return
      const target: Box = [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]
      regions.push({ source, target })
    }
    add(areas.title, title)
    if (excerpt && !comments.includes(excerpt)) add(areas.excerpt, excerpt)
    if (comments.length === areas.comments?.length) comments.forEach((el,i) => add(areas.comments[i],el))
    const key = JSON.stringify([width,height,regions])
    if (key === previous) return
    previous = key
    if (canvas.getAttribute("data-ink-fit")) {
      // Fit the entire drawing without stretching a line or circle.
      const scale = Math.min(width / frame[2], height / frame[3])
      const offset = [origin[0] - (width / scale - frame[2]) / 2, origin[1] - (height / scale - frame[3]) / 2]
      draw(mapInk(ss, offset, frame, frame[2] * scale, frame[3] * scale, []))
    } else draw(mapInk(ss, origin, frame, width, height, regions))
  }
  layout()
  const Observer = canvas.ownerDocument.defaultView.ResizeObserver
  if (Observer) {
    const observer = new Observer(layout)
    for (const element of [body, ...children]) observer.observe(element)
    return () => observer.disconnect()
  }
}
