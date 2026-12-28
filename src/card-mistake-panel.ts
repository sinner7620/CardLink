import { delay, showHUD } from 'marginnote'
import { clSideInk, clSideLevel, clSideLink, clSidePalette, clSidePositionLink, clSideReveal, clSideRow, clSideSurface } from './card-side-native'
import { sceneErrorReasons, type ErrorReason } from './error-reasons'
import type { MistakeLevel } from './mistake-domain'

export interface CardMistakeFeedback { level: MistakeLevel; reason?: ErrorReason; oneShot?: boolean }
type Point = { x: number; y: number }
type Rect = Point & { width: number; height: number }
type Submit = (feedback: CardMistakeFeedback) => Promise<void>
type Drag = {
  sender: any; start: Point; last: Point; moved: boolean; toggle: boolean
}
interface Panel {
  host: any
  side: boolean
  frame: Rect
  reasonFrame?: Rect
  step?: number
  painted?: {selected?: number; reason: number; level?: number; count: number}
  view: UIView
  reasonArea?: UIView
  levels: UIButton[]
  arrows: UIButton[]
  reasons: UIButton[]
  highlights: UIView[]
  palette: ReturnType<typeof clSidePalette>
  firstLink?: UIView
  secondLink?: UIView
  outsideHost?: any
  mark?: UIButton
  outside?: UITapGestureRecognizer
  options: ErrorReason[]
  level?: MistakeLevel
  current?: MistakeLevel
  drag?: Drag
  busy: boolean
  submit: Submit
  resolve(result: { cancelled?: boolean }): void
  direction: number
  row: number
  reasonWidth: number
}
const names = ['不会', '不熟', '掌握']
const clamp = (n: number, max: number) => Math.max(6, Math.min(n, max - 6))
const inside = (f: Rect, p: Point) => p.x >= f.x && p.x < f.x + f.width && p.y >= f.y && p.y < f.y + f.height

export function cardMistakeGeometry(card: Rect, bounds: { width: number; height: number }, side: boolean) {
  const right = bounds.width - card.x - card.width, left = card.x
  const direction = right >= 268 || right >= left ? 1 : -1
  const available = side ? Math.min(bounds.width - 22, Math.max(left, right) - 22) : bounds.width - 22
  // The web reference has names only. Reserve one extra 12pt cell for review intervals.
  const width = Math.min(114, Math.max(60, Math.floor(available * .48)))
  const reasonWidth = Math.min(132, Math.max(48, available - width))
  const row = Math.min(36, Math.floor((bounds.height - 22) / 3))
  const height = row * 3 + 10
  const x = direction > 0 ? clamp(card.x + card.width + 8, bounds.width - width - reasonWidth - 8)
    : Math.max(reasonWidth + 14, clamp(card.x - width - 8, bounds.width - width))
  const y = clamp(card.y + (side ? 61.5 : card.height / 2) - height / 2, bounds.height - height)
  return { frame: { x, y, width, height }, direction, row, reasonWidth }
}

export function bindSideDrag(owner: any, button: UIButton, action = 'onCardMistakeDrag:') {
  const gesture = new UILongPressGestureRecognizer(owner, action)
  gesture.minimumPressDuration = 0
  gesture.cancelsTouchesInView = true
  button.addGestureRecognizer(gesture)
}

// Same window-level simultaneous observation as the native quick menu. A plain
// study-view tap loses to the mind map's recognizer even with cancellation off.
let outsideDelegate: any
type Outside = Pick<Panel, 'host' | 'outsideHost' | 'outside'>
function observeOutside(owner: any, p: Outside) {
  const tap = new UITapGestureRecognizer(owner, 'onCardMistakePanelOutsideTap:')
  tap.cancelsTouchesInView = false
  tap.delaysTouchesBegan = false
  tap.delaysTouchesEnded = false
  try {
    outsideDelegate ||= JSB.defineClass('CardLinkSideTapDelegate : UIViewController <UIGestureRecognizerDelegate>', {
      gestureRecognizerShouldRecognizeSimultaneouslyWithGestureRecognizer(_tap: any, _other: any) { return true }
    }, {}).new()
    tap.delegate = outsideDelegate
  } catch { /* Older hosts can still deliver ordinary taps. */ }
  p.outsideHost = p.host.window ?? owner.window ?? p.host
  p.outside = tap
  p.outsideHost.addGestureRecognizer(tap)
}

export function stopToolbarObservation(owner: any) {
  const watch: Outside | undefined = owner.cardLinkToolbarWatch
  if (watch?.outside) watch.outsideHost.removeGestureRecognizer(watch.outside)
  owner.cardLinkToolbarWatch = undefined
}

// A toggle or cancelled drag leaves the flag visible. The host may have
// already sent its single popup-close notification during the initial press.
export function collapseCardMistakePanel(owner: any, p: Panel) {
  closeCardMistakePanel(owner)
  if (p.side && owner.answerToolbar && !owner.answerToolbar.hidden) {
    const watch = owner.cardLinkToolbarWatch = { host: p.host }
    observeOutside(owner, watch)
  }
}

export function closeCardMistakePanel(owner: any = self, result = { cancelled: true }) {
  const p: Panel = owner.cardMistakePanel
  if (!p) return
  owner.cardMistakePanel = undefined
  p.drag = undefined
  if (p.mark) {
    p.mark.backgroundColor = UIColor.clearColor()
    clSideInk(p.mark,p.palette.ink)
  }
  ;(p.view as any).removeFromSuperview()
  ;(p.reasonArea as any)?.removeFromSuperview()
  ;(p.firstLink as any)?.removeFromSuperview()
  ;(p.secondLink as any)?.removeFromSuperview()
  if (p.outside) p.outsideHost.removeGestureRecognizer(p.outside)
  if (!p.busy || !result.cancelled) p.resolve(result)
}

function paint(p: Panel, reason = -1) {
  const selected = p.level ?? p.current
  const old = p.painted
  if (old && old.selected === selected && old.level === p.level && old.reason === reason && old.count === p.reasons.length) return
  p.painted = {selected,reason,level:p.level,count:p.reasons.length}
  p.levels.forEach((b, i) => {
    if (old && old.selected !== i && selected !== i) return
    const focused = selected === i
    const ink = focused ? p.palette.focus[i] : p.palette.ink
    p.highlights[i].backgroundColor = focused ? p.palette.fill[i] : UIColor.clearColor()
    clSideInk(b,ink)
    clSideInk(p.arrows[i],focused ? ink : p.palette.muted)
  })
  p.reasons.forEach((b, i) => {
    if (old && old.count === p.reasons.length && old.reason !== i && reason !== i) return
    const level = i === reason ? p.level : undefined
    b.backgroundColor = level !== undefined ? p.palette.fill[level] : UIColor.clearColor()
    clSideInk(b,level !== undefined ? p.palette.focus[level] : p.palette.ink)
  })
}

function choose(owner: any, p: Panel, level?: MistakeLevel) {
  const changed = p.level !== level
  p.level = level
  const area = p.reasonArea
  if (area) {
    if (level === undefined || level === 2) {
      area.hidden = true
      p.reasonFrame = undefined
      if (p.secondLink) p.secondLink.hidden = true
    }
    else if (changed || !p.reasonFrame) {
      const f = p.frame, bounds = p.host.bounds
      const x = p.direction > 0 ? f.x + f.width + 8 : f.x - p.reasonWidth - 8
      const center = f.y + 5 + (level + .5) * p.row
      const y = clamp(center - 22, bounds.height - area.frame.height)
      const target = { ...area.frame, x, y }
      clSidePositionLink(p.secondLink,target,p.direction,center)
      const opening = !p.reasonFrame
      p.reasonFrame = target
      area.frame = target
      area.hidden = false
      if (opening && !p.drag) clSideReveal(area,p.direction,p.reasons)
    }
  }
  paint(p)
}

export async function showCardMistakePanel(owner: any, host: any, card: Rect, title: string,
  current: MistakeLevel | undefined, submit: Submit, hint: (level: MistakeLevel) => string,
  sideOptions?: Promise<ErrorReason[]>, menuBook?: string): Promise<{ cancelled?: boolean }> {
  if (owner.cardMistakePanel?.busy || owner.cardMistakeSaving) return { cancelled: true }
  stopToolbarObservation(owner)
  closeCardMistakePanel(owner)
  let resolve!: Panel['resolve']
  const result = new Promise<{cancelled?: boolean}>(done => { resolve = done })
  const side = !!sideOptions
  const {frame, direction, row, reasonWidth} = cardMistakeGeometry(card, host.bounds, side)
  const palette = clSidePalette()
  const p: Panel = { host, side, frame, current, submit, resolve, direction, row, reasonWidth, busy: false,
    view: clSideSurface(owner,frame,'levels',palette), levels: [], arrows: [], reasons: [], options: [], highlights: [],
    palette, mark: side ? owner.mistakeToolbarButton : undefined }
  owner.cardMistakePanel = p
  try {
    const options = sideOptions ?? sceneErrorReasons(owner,menuBook)
    if (!side) await delay(.01)
    if (owner.cardMistakePanel !== p) return result
    if (p.mark) {
      p.mark.backgroundColor = palette.fill[3]
      clSideInk(p.mark,palette.focus[3])
    }
    host.addSubview(p.view)
    if (side) {
      p.firstLink = clSideLink(owner,host,'one',direction,palette)
      clSidePositionLink(p.firstLink,frame,direction,card.y+61.5)
    }
    names.forEach((name,i) => {
      const label = name + ' ' + hint(i as MistakeLevel)
      const {b,arrow,band} = clSideLevel(owner,p.view,i,label,frame.width,row,direction,palette)
      ;(b as any).accessibilityLabel = title + '，' + label
      ;(arrow as any).accessibilityLabel = i === 2 ? label : name + '，选择错因'
      bindSideDrag(owner,b)
      p.levels.push(b)
      p.arrows.push(arrow)
      p.highlights.push(band)
    })
    paint(p)
    clSideReveal(p.view,direction)
    observeOutside(owner,p)
    // Closing or committing a grade must not wait for the scene template.
    void options.then(items => {
      if (owner.cardMistakePanel !== p || !items.length) return
      p.options = items
      const step = p.step = Math.min(36,Math.floor((host.bounds.height-21)/p.options.length))
      const area = p.reasonArea = clSideSurface(owner,
        {x:0,y:0,width:reasonWidth,height:step*p.options.length+9},'reasons',palette)
      area.hidden = true
      host.addSubview(area)
      p.secondLink = clSideLink(owner,host,'two',direction,palette)
      p.options.forEach((option,i) => {
        const b = clSideRow(owner,area,option.label,{x:5,y:5+step*i,width:reasonWidth-10,height:step-1},
          'onCardMistakePanelReason:',palette.ink,11,8)
        bindSideDrag(owner,b)
        p.reasons.push(b)
      })
      choose(owner, p, p.level)
      if (p.drag) paint(p,reasonAt(p,p.drag.last))
    }).catch(error => {
      if (owner.cardMistakePanel === p) showHUD(String(error), 4)
    })
  } catch (error) {
    if (owner.cardMistakePanel === p) closeCardMistakePanel(owner)
    throw error
  }
  return result
}

async function save(owner: any, p: Panel, level: MistakeLevel, reason?: ErrorReason) {
  if (owner.cardMistakePanel !== p || p.busy || owner.cardMistakeSaving) return
  p.busy = owner.cardMistakeSaving = true
  try {
    await p.submit(reason && level !== 2 ? { level, reason: { ...reason }, oneShot: true } : { level })
    if (owner.cardMistakePanel === p) {
      closeCardMistakePanel(owner, { cancelled: false })
      if (p.side && owner.answerToolbar) owner.answerToolbar.hidden = true
    } else p.resolve({ cancelled: false })
  } catch (e) {
    if (owner.cardMistakePanel === p) {
      paint(p)
      showHUD(String((e as Error).message || e), 4)
    } else p.resolve({ cancelled: true })
  } finally { p.busy = owner.cardMistakeSaving = false }
}

export function onCardMistakePanelLevel(sender: UIButton) {
  const p: Panel = self.cardMistakePanel
  const i = p && sender === p.arrows[2] ? 2 : p?.levels.indexOf(sender)
  if (i >= 0 && !p.drag) return save(self, p, i as MistakeLevel)
}
export function onCardMistakeExpand(sender: UIButton) {
  const p: Panel = self.cardMistakePanel
  const i = p?.arrows.indexOf(sender)
  if (i >= 0 && i < 2 && !p.busy && !p.drag) choose(self, p, i as MistakeLevel)
}
export function onCardMistakePanelReason(sender: UIButton) {
  const p: Panel = self.cardMistakePanel
  const i = p?.reasons.indexOf(sender)
  if (i >= 0 && !p.drag && p.level !== undefined && p.level !== 2) return save(self, p, p.level, p.options[i])
}
export function onCardMistakePanelOutsideTap(sender: any) {
  const p: Panel = self.cardMistakePanel
  const watch: Outside | undefined = self.cardLinkToolbarWatch
  if (!p && watch && watch.outside === sender) {
    const toolbar = self.answerToolbar
    if (toolbar && inside(toolbar.frame, sender.locationInView(watch.host))) return
    if (toolbar) toolbar.hidden = true
    stopToolbarObservation(self)
    return
  }
  if (!p || p.outside !== sender) return
  const point = sender.locationInView(p.host)
  if (!inside(p.view.frame, point) && (!p.reasonArea || p.reasonArea.hidden || !inside(p.reasonArea.frame, point)) &&
      !(p.side && self.answerToolbar && inside(self.answerToolbar.frame, point))) {
    if (p.side && self.answerToolbar) self.answerToolbar.hidden = true
    closeCardMistakePanel()
  }
}
// Keep JSB frame reads out of the pointer loop. The backing animation never
// changes these hit rectangles. Padding and the 1pt inter-row gap cancel.
function reasonAt(p: Panel, point: Point) {
  const frame = p.reasonFrame
  if (!frame || !p.step) return -1
  const x = point.x-frame.x, y = point.y-frame.y-5
  if (x < 5 || x >= frame.width-5 || y < 0 || y % p.step >= p.step-1) return -1
  const index = Math.floor(y/p.step)
  return index < p.reasons.length ? index : -1
}

function gradeAt(p: Panel, y: number) {
  const i = Math.floor((y-p.frame.y-5)/p.row)
  return i >= 0 && i < 3 ? i : -1
}

export function onCardMistakeDrag(sender: any, toggle = false) {
  const p: Panel = self.cardMistakePanel
  if (!p || p.busy) return
  const state = Number(sender.state)
  if (state >= 4) {
    if (p.drag?.sender === sender) collapseCardMistakePanel(self,p)
    return
  }
  const point: Point = sender.locationInView(p.host)
  if (state === 1) {
    const i = p.levels.indexOf(sender.view)
    if (p.drag || (i < 0 && !p.reasons.includes(sender.view) && !(p.side && sender.view === self.mistakeToolbarButton))) return
    p.drag = { sender, start: point, last: point, moved: false, toggle }
    if (i >= 0) choose(self, p, i as MistakeLevel)
    else if (sender.view === self.mistakeToolbarButton) choose(self, p)
    else paint(p, p.reasons.indexOf(sender.view))
    return
  }
  const drag = p.drag
  if (!drag || drag.sender !== sender) return
  drag.moved ||= Math.hypot(point.x - drag.start.x, point.y - drag.start.y) > 5
  const f = p.frame
  const x = point.x-f.x
  const i = x >= 5 && x < f.width-5 ? gradeAt(p,point.y) : -1
  const dx = (point.x-drag.last.x)*p.direction
  if (i < 0) {
    const exit = p.direction > 0 ? f.x+f.width-5 : f.x+5
    if (dx > 0 && (point.x-exit)*p.direction >= 0 && (exit-drag.last.x)*p.direction >= 0) {
      // A dropped move can skip a complete row or the entire column. Use the
      // last sampled row if available, otherwise intersect the outward edge.
      const t = (exit-drag.last.x)/(point.x-drag.last.x)
      const crossed = gradeAt(p,drag.last.y+t*(point.y-drag.last.y))
      const level = gradeAt(p,drag.last.y) === p.level ? p.level : crossed
      if (level >= 0) choose(self,p,level as MistakeLevel)
    }
  }
  const reason = reasonAt(p,point)
  if (state === 3) {
    p.drag = undefined
    if (p.side && self.answerToolbar && inside(self.answerToolbar.frame, point)) {
      if (drag.moved || drag.toggle || sender.view !== self.mistakeToolbarButton) collapseCardMistakePanel(self,p)
      return
    }
    if (i >= 0) return save(self, p, i as MistakeLevel)
    if (reason >= 0 && p.level !== undefined && p.level !== 2) return save(self, p, p.level, p.options[reason])
    // Until the template arrives only the first row beside the grade is certain.
    if (!p.reasonArea && p.level !== undefined && p.level !== 2) {
      const offset = p.direction > 0 ? x-f.width : -x
      if (offset >= 13 && offset < p.reasonWidth+3 && gradeAt(p,point.y) === p.level)
        return save(self,p,p.level)
    }
    collapseCardMistakePanel(self,p)
    return
  }
  drag.last = point
  if (i >= 0) {
    choose(self, p, i as MistakeLevel)
  } else if (p.side && self.answerToolbar && inside(self.answerToolbar.frame, point)) choose(self, p)
  else paint(p, reason)
}
