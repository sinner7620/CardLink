// Both the embedded detail plan and the review queue supply generated cards.
// Strip the inline runtime before parsing, keeping image/ink bytes out of DOM.
export function previewMarkup(html: string, add: (value: string) => number) {
  const end = html.lastIndexOf("</article>")
  if (end < 0) throw new Error("卡片内容不完整")
  const markup = (html.slice(0, end) + "</article></body></html>").replace(
    /\b(src="data:image\/[\w.+-]+;base64,|data-drawing=")([A-Za-z0-9+/=\r\n]+)"/g,
    (_all, prefix: string, data: string) => {
      const image = prefix.startsWith("src=")
      const value = image ? prefix.slice(5) + data : data
      const index = add(value)
      return `data-preview-${image ? "image" : "drawing"}="${index}"`
    })
  return markup
}
