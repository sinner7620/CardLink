// Production view layer ported from ui-preview/CardLink-native-side-prototype.js.
// The caller owns targets, recognition, records and submission.
import { createWindowSurface } from './window-opacity'
import { UI_COLORS } from './ui-tokens'

type Rect = {x:number; y:number; width:number; height:number}
type Ink = ReturnType<typeof UIColor.colorWithHexString>
const tones = [UI_COLORS.level0, UI_COLORS.level1, UI_COLORS.level2, UI_COLORS.action]
const lightFills = ['#ffe9e7','#fff1df','#e4f8e9','#fff0d9']
const darkInk = ['#ffaaa4','#ffd18b','#85e9a1','#ffd18b']
const color = (hex: string, alpha = 1) => UIColor.colorWithHexString(hex).colorWithAlphaComponent(alpha)

export function clSidePalette() {
  // Read native label contrast, not the document paper colour. Some JSB versions
  // expose only a dynamic UIColor: keep it and use translucent tints in that case.
  const ink: Ink = new (UILabel as any)({x:0,y:0,width:1,height:1}).textColor
  let dark: boolean | undefined
  try {
    const hex = String(ink?.hexStringValue).replace(/^#/, '')
    if (/^[\da-f]{6}([\da-f]{2})?$/i.test(hex)) dark = parseInt(hex.slice(0,2),16) > 127
  } catch {}
  return {
    ink, dark,
    fill: tones.map((tone,i) => dark === false ? color(lightFills[i]) : color(tone, dark ? .18 : .14)),
    focus: tones.map((tone,i) => dark === false ? color(i === 3 ? '#b96900' : tone) : dark ? color(darkInk[i]) : ink),
    muted: dark === undefined ? ink?.colorWithAlphaComponent(.5) : color('#a2a2a7')
  }
}
type Palette = ReturnType<typeof clSidePalette>
const images = new Map<string, ReturnType<typeof UIImage.imageWithDataScale>>()
function art(owner: any, name: string, frame: Rect, scale = 3): any {
  if (!owner?.mainPath) return
  const path = owner.mainPath + '/review-toolbar/side-' + name + '.png'
  try {
    let image = images.get(path)
    if (!image) {
      const data = NSData.dataWithContentsOfFile(path)
      image = data && UIImage.imageWithDataScale(data, scale)
      if (!image) throw Error('PNG unavailable')
      images.set(path,image)
    }
    let iv: any
    try {
      iv = new (globalThis as any).UIImageView(frame)
      iv.image = image
      iv.contentMode = name === 'answer' || name === 'mark' ? 1 : 0
    } catch {
      // Keep the verified UIButton image path for JSB builds without UIImageView.
      if (name === 'pill' || name === 'levels' || name === 'reasons') return
      iv = UIButton.buttonWithType(0)
      iv.frame = frame
      iv.setImageForState(image,0)
      iv.isAccessibilityElement = false
    }
    iv.userInteractionEnabled = false
    return iv
  } catch (error) { console.log('CardLink side art unavailable: '+name+' '+String(error)) }
}

const materials = new WeakMap<UIView,UIView>()
export function clSideSurface(owner: any, frame: Rect, kind: 'pill'|'levels'|'reasons', palette: Palette) {
  const radius = kind === 'pill' ? 22 : 17
  const view = createWindowSurface(frame)
  view.backgroundColor = UIColor.clearColor()
  // Clip the original clSideSurface material, leave its host free to cast a shadow.
  const layer = view.layer as any
  layer.cornerRadius = radius
  layer.masksToBounds = false
  layer.shadowColor = color('#000000')
  layer.shadowOffset = {width:0,height:4}
  layer.shadowRadius = 7
  layer.shadowOpacity = palette.dark ? .16 : .075
  const bounds = {...frame,x:0,y:0}
  const backing: any = new UIView(bounds)
  backing.layer.cornerRadius = radius
  backing.layer.masksToBounds = true
  backing.userInteractionEnabled = false
  backing.backgroundColor = UIColor.clearColor()
  try {
    const glass: any = new UIToolbar(bounds)
    glass.barStyle = 0
    glass.translucent = true
    glass.backgroundColor = UIColor.clearColor()
    glass.userInteractionEnabled = false
    glass.alpha = palette.dark === false ? 1 : .82
    backing.addSubview(glass)
  } catch {
    backing.backgroundColor = color(palette.dark ? '#39393d' : UI_COLORS.surface,.9)
  }
  const film = art(owner,kind,bounds)
  if (film) {
    film.alpha = palette.dark === false ? 1 : .10
    backing.addSubview(film)
  }
  backing.layer.borderColor = color('#ffffff',palette.dark === false ? .85 : .23)
  backing.layer.borderWidth = palette.dark === false ? 1 : .65
  view.addSubview(backing)
  materials.set(view,backing)
  return view
}

// Mirror the web keyframes on the clipped material only. Touch frames are final
// from the first sample, even when a drag crosses the opening sheet immediately.
export function clSideReveal(view: UIView, direction: number, rows?: UIButton[]) {
  const reduced = (globalThis as any).UIAccessibility?.isReduceMotionEnabled
  if ((typeof reduced === 'function' ? reduced() : reduced) ||
    typeof MNUtil === 'undefined' || typeof MNUtil.animate !== 'function') return
  const material: any = materials.get(view)
  if (!material) return
  const final = {...material.frame}
  const width = final.width * (rows ? .18 : .88)
  material.frame = {x:direction > 0 ? 0 : final.width-width,y:0,
    width,height:final.height}
  material.alpha = rows ? .6 : .88
  if (rows) {
    rows.forEach((b:any) => { b.alpha = .35 })
    void MNUtil.animate(() => rows.forEach((b:any) => { b.alpha = 1 }),.11)
  }
  void MNUtil.animate(() => { material.frame = final; material.alpha = 1 },rows ? .15 : .135)
}

// UIButton insets were ignored on Catalyst. Keep an accessible button over the
// full hit area and give each visible glyph its own non-interactive rectangle.
const captions = new WeakMap<UIButton, UILabel>()
export function clSideTitle(b: UIButton, text: string) {
  b.setTitleForState(text,0)
  const caption = captions.get(b)
  if (caption) caption.text = text
}
export function clSideInk(b: UIButton, ink: Ink) {
  const caption = captions.get(b)
  if (caption) caption.textColor = ink
  else b.setTitleColorForState(ink,0)
}
export function clSideRow(owner: any, parent: UIView, text: string, frame: Rect, action: string,
  ink: Ink, left = 0, right = 0, size = 12) {
  const b = UIButton.buttonWithType(0)
  b.frame = frame
  b.layer.cornerRadius = 12
  b.backgroundColor = UIColor.clearColor()
  b.titleLabel.font = UIFont.systemFontOfSize(size)
  b.setTitleForState(text,0)
  if (left || right) {
    const label = new (UILabel as any)({x:left,y:0,width:frame.width-left-right,height:frame.height})
    label.userInteractionEnabled = false
    label.isAccessibilityElement = false
    label.textAlignment = 0
    label.font = UIFont.systemFontOfSize(size)
    label.adjustsFontSizeToFitWidth = true
    label.text = text
    b.setTitleColorForState(UIColor.clearColor(),0)
    b.addSubview(label)
    captions.set(b,label)
  }
  clSideInk(b,ink)
  b.addTargetActionForControlEvents(owner,action,1 << 6)
  parent.addSubview(b)
  return b
}

function clSideAddIcon(owner: any, button: UIButton, name: string) {
  const iv = art(owner,name,{x:9,y:10,width:17,height:17},60/17)
  if (iv) button.addSubview(iv)
}

export function clSideCreateNative(owner: any) {
  const palette = clSidePalette()
  const root = clSideSurface(owner,{x:0,y:0,width:106,height:84},'pill',palette)
  const answer = clSideRow(owner,root,'查找答案',{x:4,y:4,width:98,height:37},'onAnswerToolbarSingleTap:',palette.ink,32,6)
  const mark = clSideRow(owner,root,'标记错题',{x:4,y:43,width:98,height:37},'onMistakeToolbarClick:',palette.ink,32,6)
  mark.addTargetActionForControlEvents(owner,'onMistakeToolbarPress:',1 << 0)
  answer.layer.cornerRadius = mark.layer.cornerRadius = 18
  clSideAddIcon(owner,answer,'answer')
  clSideAddIcon(owner,mark,'mark')
  const line: any = new UIView({x:13,y:41.5,width:80,height:1})
  line.backgroundColor = palette.ink?.colorWithAlphaComponent(.06) ?? UIColor.clearColor()
  line.userInteractionEnabled = false
  root.addSubview(line)
  root.hidden = true
  return {root,answer,mark}
}

export function clSideLevel(owner: any, view: UIView, i: number, label: string, width: number,
  row: number, direction: number, palette: Palette) {
  const y = 5 + row*i, reverse = direction < 0 && i < 2
  const band: any = new UIView({x:5,y,width:width-10,height:row})
  band.layer.cornerRadius = 12
  band.userInteractionEnabled = false
  view.addSubview(band)
  const edge = Math.min(20,Math.floor(width*.21)), start = 5 + (reverse ? edge : 0)
  const compact = width < 100
  const dot: any = new UIView({x:start+(compact?3:7),y:y+(row-8)/2,width:8,height:8})
  dot.backgroundColor = color(tones[i])
  dot.layer.cornerRadius = 4
  dot.userInteractionEnabled = false
  view.addSubview(dot)
  const b = clSideRow(owner,view,label,{x:start,y,width:width-10-edge,height:row},
    'onCardMistakePanelLevel:',palette.ink,compact?14:22,0,12)
  const arrow = clSideRow(owner,view,i===2?'✓':reverse?'‹':'›',
    {x:reverse?5:width-edge-5,y,width:edge,height:row},
    i===2?'onCardMistakePanelLevel:':'onCardMistakeExpand:',palette.muted,0,0,15)
  return {b,arrow,band}
}

export function clSideLink(owner: any, host: UIView, name: 'one'|'two', direction: number, palette: Palette) {
  const image = art(owner,name+(direction<0?'-left':'')+(palette.dark?'-dark':''),{x:0,y:0,width:10,height:28})
  if (image) {
    image.hidden = true
    if (palette.dark === undefined) image.alpha = .45
    host.addSubview(image)
  }
  return image
}
export function clSidePositionLink(link: any, frame: Rect, direction: number, center: number) {
  if (!link) return
  link.frame = {x:direction>0 ? frame.x-9 : frame.x+frame.width-1,y:center-14,width:10,height:28}
  link.hidden = false
}
