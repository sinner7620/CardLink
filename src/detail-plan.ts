import { delay, MN } from "marginnote"
import { cardHtmlSteps, renderCardHtml, type PreviewIndex } from "./card-html"
import { appendBoundMindMapHandwriting, boundInkSteps, sketchVersion } from "./bound-handwriting"
import { loadMatcherSettings } from "./settings"

export type DetailPlan = {
  question: boolean
  identity: string
  version: () => string | undefined
  release?: () => void
  media: (hash: string) => string | undefined
  first: (index: PreviewIndex) => string
  complete: (active: () => boolean, fallback?: boolean, index?: PreviewIndex, paused?: () => boolean) => Promise<string | undefined>
}

// Both phases refer to the same indexed media. Retain no JSB notes or images.
export function detailPlan(book: string, id: string, title: string, question: boolean, children: boolean, binding: unknown): DetailPlan {
  const settings = loadMatcherSettings()
  const collapse = !question && settings.autoCollapseComments
  const resolve = (key: string) => MN.db.getNoteById(key)
  const identity = JSON.stringify([book, id, title, question, children, binding, collapse, settings.boundHandwritingDisplay])
  function media(hash: string) {
    try {
      const value = MN.db.getMediaByHash(hash)?.base64Encoding()
      return value ? String(value) : undefined
    } catch { return undefined }
  }
  function root() {
    const note = resolve(id)
    if (!note) throw new Error("卡片暂不可读")
    return note
  }
  return {
    identity, question, media,
    version() {
      try {
        const note = root()
        const sketch = question ? sketchVersion(book, id) : ""
        if (sketch === undefined) return
        const versions = []
        for (const item of [note, ...(children ? Array.from(note.childNotes || []) : [])]) {
          const date = item.modifiedDate
          const time = date instanceof Date ? date.getTime() : String(date || "")
          // Linked content has an independent lifetime. Do not accept a
          // parent timestamp as proof that a linked document is current.
          if (!time || Array.from(item.comments || []).some((c:any) => c.type === "LinkNote" || /^marginnote[34]app:\/\/note\//.test(String(c.text || "").trim()))) return
          versions.push([item.noteId, time, item.excerptPic?.paint, (item.excerptPic as any)?.drawing])
        }
        return JSON.stringify([versions, sketch])
      } catch { return undefined }
    },
    first(previewIndex) {
      const excerpt = Object.assign((hash:string) => media(hash), { previewIndex })
      return renderCardHtml(root(), title, resolve, excerpt, media, false, false, false, { comments:false, handwriting:false })
    },
    async complete(active, fallback = false, previewIndex, paused) {
      async function resume() {
        while (active() && paused?.()) await delay(.05)
      }
      await delay(.016)
      if (paused?.()) await resume()
      if (!active()) return
      const images = Object.assign((hash:string) => media(hash), { previewIndex })
      const steps = cardHtmlSteps(root(), title, resolve, images, media, collapse, children, fallback)
      let start = Date.now(), count = 0
      while (active()) {
        const step = steps.next()
        if (step.done) {
          if (!question) return step.value
          await delay(.008)
          if (paused?.()) await resume()
          if (!active()) return
          const ink = boundInkSteps(book, id)
          let layer = ink.next()
          while (!layer.done) {
            await delay(.008)
            if (paused?.()) await resume()
            if (!active()) return
            layer = ink.next()
          }
          return appendBoundMindMapHandwriting(step.value, layer.value, true)
        }
        if (++count >= 4 || Date.now() - start >= 5) {
          await delay(.008)
          if (paused?.()) await resume()
          start = Date.now()
          count = 0
        }
      }
    }
  }
}
