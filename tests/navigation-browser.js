import bridge from "../web/src/lib/mnBridge"
import { previewSend } from "../web/src/lib/previewBridge"
import "../web/src/main.jsx"

const size = Number(location.hash.slice(1))
const now = Date.now()
const records = Array.from({ length: Math.max(438, size) }, (_, i) => ({
  recordId: String(i), sourceTitle: "原题 " + i, sourceNoteId: "q"+i, noteAvailable: true,
  level: i % 3, reviewCount: 0, history: [], sourceNotebookTitle: "测试",
  createdAt: new Date(now - i * 10000).toISOString(),
  nextReviewAt: new Date(i < (size === 1 ? 428 : size) ? now - (2 + i * 71 % 431) * 86400000
    : i === (size === 1 ? 428 : size) ? now : now + 864000000).toISOString()
}))
localStorage.setItem("cardlink.workbench.preferences.v1.review.fixed.status", JSON.stringify(size === 1 ? "today" : "overdue"))
bridge.send = async (command, payload) => {
  if (command === "dashboard") {
    const data = await previewSend(command)
    data.reviewAlgorithm = "fixed"
    Object.assign(data.mistakes, { records, recordsComplete: true, totalCount: records.length })
    data.manualTodayIds = []
    return data
  }
  if (command === "mistakeDetail" || command === "mistakeQuestion") {
    const id = payload.recordId
    await new Promise(resolve => setTimeout(resolve, Number(id) % 2 ? 80 : 10))
    const html = text => '<article class="card">'+text+id+'</article><script>window.__mnMountCardPreview=()=>null</script>'
    return { record: records[id], questionHtml: html("题"), answers: [{ id:"a"+id, html:html("答") }] }
  }
  return null
}
