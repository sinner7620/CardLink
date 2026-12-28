import { pkDrawingRendererScript } from "./pkdrawing-renderer"
import { hasUnsupportedMarginNoteUrl, renderMarkdown } from "./markdown"
import { isTagComment, noteLinkTarget } from "./safe-note"
import { imageMimeFromBase64 } from "./base64"
import { escapeHtml } from "./html-utils"
import { UI_COLORS } from "./ui-tokens"
import { answerInkCommentIdentity } from "./answer-ink-comment"
declare const __CARD_PREVIEW_SCRIPT__: string

export { escapeHtml } from "./html-utils"

export type NoteResolver = (noteId: string) => any
export type PreviewIndex = (hash: string, image: boolean) => number
export type MediaResolver = ((hash: string) => string | undefined) & { previewIndex?: PreviewIndex }
export type DrawingResolver = (hash: string) => string | undefined

export interface CardContentOptions {
  handwriting?: boolean
  comments?: boolean
  /** The independent preview shows the root card's annotations separately. */
  excludeAnswerInk?: boolean
  respectCommentDisplay?: boolean
}

function arrayOf<T>(value: unknown): T[] {
  try {
    return value ? Array.from(value as ArrayLike<T>) : []
  } catch {
    return []
  }
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function imageBlock(paint: unknown, resolveMedia: MediaResolver): string {
  const hash = textOf(paint)
  if (!hash) return ""
  const base64 = resolveMedia(hash)
  return base64
    ? `<figure><img data-media-id="${escapeHtml(hash)}" src="data:${imageMimeFromBase64(base64)};base64,${base64}" /></figure>`
    : '<div class="missing-image">图片资源不可用</div>'
}

function drawingBlock(drawing: unknown, resolveDrawing: DrawingResolver): string {
  const hash = textOf(drawing)
  if (!hash) return ""
  const base64 = resolveDrawing(hash)
  return base64
    ? `<figure class="drawing"><canvas data-drawing-id="${escapeHtml(hash)}" data-drawing="${base64}"></canvas></figure>`
    : '<div class="missing-image">未读取到手写数据</div>'
}

function paintNoteBlock(
  paint: unknown,
  drawing: unknown,
  resolveMedia: MediaResolver,
  resolveDrawing: DrawingResolver,
  includeHandwriting = true
): string {
  const paintHash = textOf(paint)
  const drawingHash = includeHandwriting ? textOf(drawing) : ""
  // Only streamed previews issue references. Normal and fallback documents
  // still embed the original media and retain the missing-resource messages.
  const index = resolveMedia.previewIndex
  if (index && (paintHash || drawingHash)) {
    const image = paintHash ? `<img data-media-id="${escapeHtml(paintHash)}" data-preview-image="${index(paintHash, true)}" />` : ""
    const overlay = image ? ' data-drawing-overlay="true"' : ""
    const ink = drawingHash ? `<canvas data-drawing-id="${escapeHtml(drawingHash)}" data-preview-drawing="${index(drawingHash, false)}"${overlay}></canvas>` : ""
    return `<figure${ink ? image ? ' class="paint-note"' : ' class="drawing"' : ""}>${image}${ink}</figure>`
  }
  if (!paintHash) return drawingBlock(drawingHash, resolveDrawing)
  if (!drawingHash) return imageBlock(paintHash, resolveMedia)

  const imageBase64 = resolveMedia(paintHash)
  const drawingBase64 = resolveDrawing(drawingHash)
  if (imageBase64 && drawingBase64) {
    return `<figure class="paint-note"><img data-media-id="${escapeHtml(paintHash)}" src="data:${imageMimeFromBase64(imageBase64)};base64,${imageBase64}" /><canvas data-drawing-id="${escapeHtml(drawingHash)}" data-drawing="${drawingBase64}" data-drawing-overlay="true"></canvas></figure>`
  }
  if (imageBase64) return `<figure><img data-media-id="${escapeHtml(paintHash)}" src="data:${imageMimeFromBase64(imageBase64)};base64,${imageBase64}" /></figure>`
  if (drawingBase64) {
    return `<figure class="drawing"><canvas data-drawing-id="${escapeHtml(drawingHash)}" data-drawing="${drawingBase64}"></canvas></figure>`
  }
  return '<div class="missing-image">图片及手写资源不可用</div>'
}

function excerptBlock(note: any, resolveMedia: MediaResolver, resolveDrawing: DrawingResolver, options: CardContentOptions): string {
  const excerptText = textOf(note?.excerptText)
  const image = paintNoteBlock(note?.excerptPic?.paint, note?.excerptPic?.drawing, resolveMedia, resolveDrawing, options.handwriting !== false)
  if (image) return image
  return excerptText ? `<div class="text-block markdown-body">${renderMarkdown(excerptText, resolveMedia)}</div>` : ""
}

function htmlCommentContent(html: string): string {
  if (!/^(?:<!doctype html[^>]*>\s*)?<(?:html|body)\b/i.test(html)) return html
  const body = /<body\b[^>]*>([\s\S]*)<\/body\s*>\s*(?:<\/html\s*>)?$/i.exec(html)
  if (!body) return html
  const styles = html.slice(0, body.index).match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)?.join("") ?? ""
  return styles + body[1]
}

function* noteBody(
  note: any,
  resolveNote: NoteResolver,
  resolveMedia: MediaResolver,
  resolveDrawing: DrawingResolver,
  visited = new Set<any>(),
  collapseComments = false,
  options: CardContentOptions = {},
  excludeAnswerInk = false
): Generator<void, string> {
  const noteId = textOf(note?.noteId)
  if (!note || visited.has(note) || (noteId && visited.has(noteId))) return ""
  visited.add(note)
  if (noteId) visited.add(noteId)
  const excerpt = excerptBlock(note, resolveMedia, resolveDrawing, options)
  const comments: string[] = []

  for (const comment of options.comments === false ? [] : arrayOf<any>(note?.comments)) {
    yield
    const type = String(comment?.type ?? "")
    const text = textOf(comment?.text)
    if (excludeAnswerInk && answerInkCommentIdentity(comment)) continue
    let content = ""
    if (type === "PaintNote") {
      content = paintNoteBlock(
        comment?.paint,
        comment?.drawing,
        resolveMedia,
        resolveDrawing,
        options.handwriting !== false
      )
    } else if (type === "HtmlNote") {
      const html = textOf(comment?.html)
      if (html || text) content = `<div class="html-block">${html ? htmlCommentContent(html) : escapeHtml(text)}</div>`
    } else if (type === "TextNote" && text && !isTagComment(text)) {
      const linkedId = noteLinkTarget(text)
      if (linkedId) {
        // MN4 note links are plain TextNote comments; render the linked note's
        // content instead of dropping it (same fallback chain as LinkNote).
        const linked = resolveNote(linkedId)
        if (linked && !visited.has(linked)) {
          content = yield* noteBody(linked, resolveNote, resolveMedia, resolveDrawing, visited, collapseComments, options)
        }
      } else if (!hasUnsupportedMarginNoteUrl(text)) {
        content = `<div class="text-block markdown-body">${renderMarkdown(text, resolveMedia)}</div>`
      }
    } else if (type === "LinkNote") {
      const mergedBlocks: string[] = []
      const mergedImage = paintNoteBlock(
        comment?.q_hpic?.paint,
        comment?.q_hpic?.drawing,
        resolveMedia,
        resolveDrawing,
        options.handwriting !== false
      )
      const mergedText = textOf(comment?.q_htext)
      if (mergedImage) mergedBlocks.push(mergedImage)
      if (!mergedImage && mergedText) {
        mergedBlocks.push(`<div class="text-block markdown-body">${renderMarkdown(mergedText, resolveMedia)}</div>`)
      }

      // Older cards may not carry q_htext/q_hpic. Only then fall back to resolving noteid.
      if (!mergedBlocks.length) {
        const linked = resolveNote(textOf(comment?.noteid))
        if (linked && !visited.has(linked)) {
          const linkedBody = yield* noteBody(linked, resolveNote, resolveMedia, resolveDrawing, visited, collapseComments, options)
          if (linkedBody) mergedBlocks.push(linkedBody)
        }
      }
      content = mergedBlocks.join("")
    }
    if (!content) continue
    const nativeCollapsed = options.respectCommentDisplay ? comment?.mnCommentDisplay?.collapsed : undefined
    const collapsed = typeof nativeCollapsed === "boolean" ? nativeCollapsed : collapseComments
    const index = comments.length
    comments.push(`<details class="card-comment" data-comment-key="${escapeHtml(`${noteId}:${index}`)}"${collapsed ? "" : " open"}><summary>评论 ${index + 1}</summary>${content}</details>`)
  }
  return excerpt + comments.join("")
}

// 统一控制器由各宿主复用，不再二次安装手势。
const cardPinchZoomScript = typeof __CARD_PREVIEW_SCRIPT__ === "string" ? __CARD_PREVIEW_SCRIPT__ : ""
const cardCommentStateScript = `(()=>{if(typeof document==='undefined')return;for(const item of document.querySelectorAll('details.card-comment[data-comment-key]')){const key='cardlink.comment.'+item.dataset.commentKey;try{const saved=localStorage.getItem(key);if(saved==='open'||saved==='closed')item.open=saved==='open'}catch{}item.querySelector('summary')?.addEventListener('click',()=>setTimeout(()=>{try{localStorage.setItem(key,item.open?'open':'closed')}catch{}},0))}})();`

export function renderCardHtml(...args: Parameters<typeof cardHtmlSteps>): string {
  const steps = cardHtmlSteps(...args)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

export function* cardHtmlSteps(
  note: any,
  questionTitle: string,
  resolveNote: NoteResolver,
  resolveMedia: MediaResolver,
  resolveDrawing: DrawingResolver = resolveMedia,
  collapseComments = false,
  includeChildren = true,
  includeRuntime = true,
  contentOptions: CardContentOptions = {}
): Generator<void, string> {
  const answerTitle = textOf(note?.noteTitle) || "答案卡片"
  const main = yield* noteBody(note, resolveNote, resolveMedia, resolveDrawing, new Set<any>(), collapseComments, contentOptions, contentOptions.excludeAnswerInk)
  const blocks: string[] = []
  for (const child of includeChildren ? arrayOf<any>(note?.childNotes) : []) {
    if (!child) continue
    yield
    const title = textOf(child?.noteTitle) || "子卡片"
    const body = yield* noteBody(child, resolveNote, resolveMedia, resolveDrawing, new Set<any>(), collapseComments, contentOptions)
    blocks.push(`<section class="child"><h2>${escapeHtml(title)}</h2>${body}</section>`)
  }
  const children = blocks.join("")

  return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=0.6,maximum-scale=3,user-scalable=yes">
<style>
:root{color-scheme:light;--mn-accent:${UI_COLORS.accent};--mn-gray-fill:${UI_COLORS.grayFill};--mn-level-0:${UI_COLORS.level0};--mn-level-1:${UI_COLORS.level1};--mn-level-2:${UI_COLORS.level2}}*{box-sizing:border-box}html,body{margin:0;padding:0;background:transparent;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#202124}body{padding:0}.card{min-height:100vh;background:#fff;padding:54px 22px 34px}.eyebrow{font-size:12px;color:#6b7280;margin-bottom:6px}.card h1{font-size:22px;line-height:1.35;margin:0 44px 18px 0}.text-block,.html-block{font-size:16px;line-height:1.7;word-break:break-word;margin:12px 0;padding:12px 14px;background:#f5f7fb;border-radius:9px}.html-block{white-space:normal}.markdown-body>:first-child{margin-top:0}.markdown-body>:last-child{margin-bottom:0}.markdown-body p,.markdown-body ul,.markdown-body ol,.markdown-body blockquote,.markdown-body pre{margin:8px 0}.markdown-body h1,.markdown-body h2,.markdown-body h3,.markdown-body h4{line-height:1.35;margin:16px 0 8px}.markdown-body h1{font-size:1.45em}.markdown-body h2{font-size:1.3em}.markdown-body h3{font-size:1.16em}.markdown-body ul,.markdown-body ol{padding-left:1.6em}.markdown-body blockquote{margin-left:0;padding-left:12px;border-left:3px solid #9ca3af;color:#4b5563}.markdown-body code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em;padding:.12em .3em;background:rgba(127,127,127,.14);border-radius:4px}.markdown-body pre{overflow:auto;padding:10px 12px;background:rgba(127,127,127,.14);border-radius:7px;white-space:pre}.markdown-body pre code{padding:0;background:none}.markdown-body table{display:block;max-width:100%;overflow:auto;border-collapse:collapse}.markdown-body th,.markdown-body td{padding:5px 9px;border:1px solid #c9ced8}.markdown-body a{color:var(--mn-accent)}.markdown-body .katex-display{display:block;margin:12px 0;overflow-x:auto;overflow-y:hidden;text-align:center}.markdown-body math{font-size:1.08em}figure{margin:14px 0;text-align:center}img,canvas[data-drawing]{display:block;max-width:100%;height:auto;margin:0 auto;border-radius:8px}canvas[data-drawing]{background:#fff}.paint-note{position:relative;display:block}.paint-note img{width:100%;height:auto}.paint-note canvas[data-drawing]{position:absolute;inset:0;width:100%;height:100%;margin:0;background:transparent;pointer-events:none}.missing-image{padding:28px;text-align:center;color:#9b1c1c;background:#fff1f1;border-radius:8px}.child{margin-top:20px;padding-top:16px;border-top:1px solid #d9dde7}.child h2{font-size:17px;margin:0 0 10px}
.card-comment{margin:8px 0;border:1px solid #dce6f2;border-radius:8px;padding:6px 10px}.card-comment summary{color:var(--mn-accent);font-size:13px;font-weight:600;cursor:pointer;transition:opacity .14s ease-out;-webkit-tap-highlight-color:transparent}.card-comment summary:active{opacity:.62}.card-comment>:not(summary){margin-top:8px}</style></head><body><article class="card"><div class="eyebrow">${escapeHtml(
    questionTitle
  )}</div><h1>${escapeHtml(answerTitle)}</h1>${main}${children}</article><script>${includeRuntime ? pkDrawingRendererScript : ""}</script><script id="cardlink-preview-runtime">${includeRuntime ? cardPinchZoomScript : ""}</script><script>${includeRuntime ? cardCommentStateScript : ""}</script></body></html>`
}
