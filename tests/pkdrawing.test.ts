import assert from "node:assert/strict"
import test from "node:test"
import { decodeStrokes, strokeBounds, strokePath } from "../src/pkdrawing-core"
import { drawingSvgDataUri } from "../src/pkdrawing-svg"

function floats(...values: number[]) {
  const buffer = Buffer.alloc(values.length * 4)
  values.forEach((value, i) => buffer.writeFloatLE(value, i * 4))
  return [...buffer]
}

function drawing(mask: number, data: number[], fixed = 0, template: number[] = []) {
  const path = [24, 2, 32, mask, 40, fixed, 50, template.length, ...template, 58, data.length, ...data]
  const transform = [13, ...floats(.5), 37, ...floats(.5), 45, ...floats(100)]
  const stroke = [42, path.length, ...path, 58, transform.length, ...transform]
  return Buffer.from([119,114,100,42,stroke.length,...stroke])
}

test("逐点宽度无需时间字段，仿射变换同时作用于笔尖和位置", () => {
  const raw = drawing(5, floats(2,3,.25, 12,23,4))
  const strokes = decodeStrokes(raw)
  assert.deepEqual(strokes[0].points.map(p => p.width), [.25,4])
  assert.equal(strokeBounds(strokes).maxX, 108)
  const svg = Buffer.from(drawingSvgDataUri(raw.toString("base64")).split(",")[1], "base64").toString()
  assert.ok(svg.includes(strokePath(strokes[0])))
  assert.match(svg, /matrix\(0.5 0 0 0.5 100 0\)/)
})

test("仅含坐标的点使用整笔共用的宽高，掩码与长度不一致时跳过该笔", () => {
  const points = floats(1,2,3,4)
  const strokes = decodeStrokes(drawing(1, points, 12, [...floats(.75), 208,7]))
  assert.deepEqual(strokes[0].points.map(p => [p.width,p.height]), [[.75,1.5],[.75,1.5]])
  assert.deepEqual(decodeStrokes(drawing(5, points)), [])
  assert.deepEqual(decodeStrokes(drawing(1, points, 4, [1])), [])
  assert.deepEqual(decodeStrokes(drawing(5, floats(1,2,3,4,5,6), 4, floats(1))), [])
})
