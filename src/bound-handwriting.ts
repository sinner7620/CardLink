import { MN, isNSNull } from "marginnote"
import { loadMatcherSettings } from "./settings"

type BoundMindMapHandwritingAsset = { hash: string; base64: string; kind: "drawing" | "image"; mime?: string }

type MapPoint = { x: number; y: number }
type NodeFrame = MapPoint & { width: number; height: number; anchor?: MapPoint; areas?: NodeAreas }

// MN 5.1.0 updateNoteSketch:sync: removes the saved sketch position
// before drawSketchToContext:box: translates by the current node frame.
// The map offset and half-size cancel when both inputs are in storage space.
function storedPosition(note: any): MapPoint | undefined {
  try {
    let value = note?.mindpos
    // mindpos is a string getter, not a declared JSBMbBookNote property.
    // Only use the host's own selector bridge when available on the verified version.
    if (value == null && typeof note?.performSelector === "function" &&
        (MN.app as any)?.appVersion === "5.1.0" && note.respondsToSelector?.("mindpos")) {
      value = note.performSelector("mindpos")
    }
    if (typeof value !== "string") return
    const [x, y] = value.split(";;;", 1)[0].split(",")
    if (x?.trim() && y?.trim() && Number.isFinite(Number(x)) && Number.isFinite(Number(y))) {
      return { x: Number(x), y: Number(y) }
    }
  } catch { /* A restricted runtime may not expose this getter. */ }
}

type Area = [number, number, number, number]
type NodeAreas = { title?: Area; excerpt?: Area; comments?: (Area | undefined)[] }

// NSValue may arrive as a bridged CGRect or as a boxed rectangle. Never call
// a CGRect-returning getter through performSelector (object return type).
function area(value: any, dx = 0, dy = 0): Area | undefined {
  if (!value) return
  let { x, y, width, height } = value
  if (x == null) {
    const text = String(typeof value.description === "function" ? value.description() : value.description ?? value)
    const match = /\{\{([^,]+),([^}]+)\},\s*\{([^,]+),([^}]+)\}\}/.exec(text)
    if (!match) return
    ;[x, y, width, height] = match.slice(1).map(Number)
  }
  if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0) {
    return [x - dx, y - dy, width, height]
  }
}

function nodeAreas(node: any, x: number, y: number): NodeAreas | undefined {
  try {
    if ((MN.app as any)?.appVersion !== "5.1.0") return
    const read = (key: string) => {
      try {
        if (!node.respondsToSelector?.(key)) return
        if (typeof node.valueForKey === "function") return node.valueForKey(key)
        return node.performSelectorWithObject?.("valueForKey:", key)
      } catch { return undefined }
    }
    const note = node.note
    const title = note.noteTitle ? area(read("titleFrame"), x, y) : undefined
    const excerpt = note.excerptPic?.paint ? area(read("highlightPicFrame"), x, y)
      : note.excerptText ? area(read("highlightTextFrame"), x, y) : undefined
    // rectForLinkNote: adds the node origin to subRectArr, so entries
    // there are already local, unlike titleFrame and highlightPicFrame.
    const rects = note.comments?.length ? read("subRectArr") : undefined
    const comments = rects?.length === note.comments?.length && rects
      ? Array.from(rects, item => area(item)) : undefined
    if (title || excerpt || comments) return { title, excerpt, comments }
  } catch { return undefined }
}

function boundFrame(noteId: string, sketch: any): NodeFrame | undefined {
  try {
    const nodes = Array.from(MN.notebookController?.mindmapView?.mindmapNodes ?? []) as any[]
    const matches = nodes.filter(node => String(node.note?.noteId ?? '') === String(noteId))
    if (matches.length !== 1) return
    const { x, y, width, height } = matches[0].frame
    if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0) {
      return { x, y, width, height, anchor: storedPosition(sketch) ?? storedPosition(matches[0].note),
        areas: nodeAreas(matches[0], x, y) }
    }
  } catch { /* The source map may be closed. */ }
}

function rasterMime(base64: string): string | undefined {
  if (base64.startsWith("iVBOR")) return "image/png"
  if (base64.startsWith("/9j/")) return "image/jpeg"
  if (base64.startsWith("R0lGOD")) return "image/gif"
  if (base64.startsWith("UklGR")) return "image/webp"
  return undefined
}

function sketchMediaHashes(note: any): string[] {
  const hashes: string[] = []
  const append = (value: any) => {
    const hash = String(value ?? "").trim()
    if (hash && !hashes.includes(hash)) hashes.push(hash)
  }
  append(note?.drawing)
  append(note?.excerptPic?.drawing)
  for (const comment of Array.from(note?.comments ?? []) as any[]) {
    append(comment?.drawing)
    append(comment?.q_hpic?.drawing)
  }
  for (const hash of String(note?.mediaList ?? "").split("-")) append(hash)
  append(note?.paint)
  append(note?.excerptPic?.paint)
  for (const comment of Array.from(note?.comments ?? []) as any[]) {
    append(comment?.paint)
    append(comment?.q_hpic?.paint)
  }
  return hashes
}

// Only version metadata is read when validating a cached document.
export function sketchVersion(notebookId: string, noteId: string) {
  try {
    const sketch = (MN.db as any).getSketchNoteForMindMapFocusNoteId?.(notebookId, noteId)
    if (sketch == null || isNSNull(sketch)) return "none"
    return JSON.stringify([sketchMediaHashes(sketch), storedPosition(sketch)])
  } catch { return undefined }
}

/**
 * 官方 JSBMbModelTool 暴露按焦点卡片读取脑图草稿的接口，但 marginnote npm
 * 的类型声明暂未包含该单数方法，因此在运行时做能力探测，并把不可用视为无附件。
 */
export function readBoundMindMapHandwriting(notebookId: string, noteId: string) {
  const steps = boundInkSteps(notebookId, noteId)
  let result = steps.next()
  while (!result.done) result = steps.next()
  return result.value
}

export function* boundInkSteps(notebookId: string, noteId: string): Generator<void, { status: "included" | "none" | "unsupported" | "unreadable"; assets: BoundMindMapHandwritingAsset[]; frame?: NodeFrame }> {
  try {
    const db: any = MN.db as any
    const readSketch = db?.getSketchNoteForMindMapFocusNoteId
    if (typeof readSketch !== "function") return { status: "unsupported", assets: [] }
    const sketch = readSketch.call(db, notebookId, noteId)
    if (sketch == null || isNSNull(sketch)) return { status: "none", assets: [] }
    const assets: BoundMindMapHandwritingAsset[] = []
    for (const hash of sketchMediaHashes(sketch)) {
      yield
      try {
        const value = db.getMediaByHash(hash)?.base64Encoding?.()
        const base64 = String(value ?? "").replace(/\s/g, "")
        if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) continue
        const mime = rasterMime(base64)
        assets.push(mime ? { hash, base64, kind: "image", mime } : { hash, base64, kind: "drawing" })
      } catch {}
    }
    const drawings = assets.filter(asset => asset.kind === "drawing")
    const selected = drawings.length ? drawings : assets
    return selected.length ? { status: "included", assets: selected, frame: drawings.length ? boundFrame(noteId, sketch) : undefined } : { status: "unreadable", assets: [] }
  } catch {
    return { status: "unreadable", assets: [] }
  }
}

export function appendBoundMindMapHandwriting(questionHtml: string, result: ReturnType<typeof readBoundMindMapHandwriting>, interactive = false): string {
  if (!result.assets.length && !interactive) return questionHtml
  // Only interactive card documents retain the title and node layout.
  const overlay = interactive && result.assets.length > 0 && questionHtml.includes("<h1>") && questionHtml.includes("</article>")
  const frame = overlay && result.frame
  const geometry = frame ? ` data-node-frame="${frame.x},${frame.y},${frame.width},${frame.height}"` : overlay ? ' data-ink-fit="true"' : ""
  const anchor = frame && frame.anchor ? ` data-ink-anchor="${frame.anchor.x},${frame.anchor.y}"` : ""
  const areas = frame && frame.areas ? ` data-ink-areas='${JSON.stringify(frame.areas)}'` : ""
  const items = result.assets.map((asset, index) => asset.kind === "image"
    ? `<figure class="bound-mindmap-handwriting-item"><img src="data:${asset.mime};base64,${asset.base64}" ${overlay ? 'data-ink-fit="true"' : ""} alt="脑图绑定手写 ${index + 1}" /></figure>`
    : `<figure class="drawing bound-mindmap-handwriting-item"><canvas data-drawing-id="mindmap-${asset.hash}" data-drawing="${asset.base64}"${geometry}${anchor}${areas}></canvas></figure>`).join("")
  const section = overlay
    ? `<style>.bound-node{position:relative}.bound-body{display:flow-root;position:relative}.bound-node .bound-mindmap-handwriting-item{margin:0}.bound-node img[data-ink-fit]{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;mix-blend-mode:multiply}.bound-node [data-estimate]{color:#6b7280;font-size:12px}</style><section aria-label="脑图绑定手写">${items}<small data-estimate ${frame ? "hidden" : ""}>脑图手写位置为估算值</small></section>`
    : `<style>.bound-mindmap-handwriting{margin-top:20px;padding-top:16px;border-top:1px solid #d9dde7}.bound-mindmap-handwriting>h2{margin:0 0 10px;font-size:14px;color:#6b7280}.bound-mindmap-handwriting-item{margin:8px 0}</style><section class="bound-mindmap-handwriting" aria-label="脑图绑定手写"><h2>脑图绑定手写</h2>${items}</section>`
  const message = result.status === "none" ? "该卡片没有绑定手写" : result.status === "unsupported" ? "当前 MarginNote 版本不支持读取绑定手写" : "绑定手写暂时无法读取"
  const content = interactive
    ? `<style>[data-bound-handwriting][hidden]{display:none!important}</style><div ${loadMatcherSettings().boundHandwritingDisplay === "always" ? 'data-bound-handwriting="always"' : 'data-bound-handwriting hidden'}>${result.assets.length ? section : `<p>${message}</p>`}</div>`
    : section
  if (overlay) {
    const start = questionHtml.indexOf("<h1>")
    const child = questionHtml.indexOf('<section class="child">', start)
    const end = child < 0 ? questionHtml.lastIndexOf("</article>") : child
    return questionHtml.slice(0, start) + '<div class="bound-node"><div class="bound-body">' + questionHtml.slice(start, end) + "</div>" + content + "</div>" + questionHtml.slice(end)
  }
  if (questionHtml.includes("</article>")) return questionHtml.replace("</article>", `${content}</article>`)
  return questionHtml.replace("</body>", `${content}</body>`)
}
