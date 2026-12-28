// R3：解码逻辑已收敛到 pkdrawing-core，本文件只负责把笔迹渲染成 SVG data URI。
import { strokeBounds, strokePath, decodeStrokes, drawingData } from "./pkdrawing-core"
import { encodeBase64Ascii } from "./base64"

export function drawingSvgDataUri(encoded: string): string {
  const strokes = decodeStrokes(drawingData(encoded))
  if (!strokes.length) throw new Error("empty-drawing")
  const { minX, minY, maxX, maxY } = strokeBounds(strokes)
  const padding = 8
  const width = Math.max(1, maxX - minX + padding * 2)
  const height = Math.max(1, maxY - minY + padding * 2)
  const paths = strokes.map(stroke =>
    `<path d="${strokePath(stroke)}" fill="${stroke.color}" transform="matrix(${stroke.transform.join(" ")})"/>`
  ).join("")
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width.toFixed(1)}" height="${height.toFixed(1)}" viewBox="${(minX - padding).toFixed(1)} ${(minY - padding).toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)}"><rect x="${(minX - padding).toFixed(1)}" y="${(minY - padding).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" fill="white"/>${paths}</svg>`
  return `data:image/svg+xml;base64,${encodeBase64Ascii(svg)}`
}
