// node tests/detail-profile-report.cjs verify 15 16 17
const fs = require("node:fs")
const path = require("node:path")
const root = path.resolve("output/detail-profile")
const [series = "", ...versions] = process.argv.slice(2)
const median = values => {
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
const fields = ["elapsed", "cpu", "avg", "peak", "cycles", "mem", "p95", "slow"]
const round = n => Math.round(n * 10) / 10
const header = ["version", "round", "phase", ...fields, "title", "request", "first", "bytes", "image", "load",
  "bytesToImage", "bytesToLoad", "full", "kept", "hot"]
const csv = [header.join(",")]
for (const version of versions) {
  const inputs = fs.readdirSync(root).filter(file => file.startsWith(series + version + "-") && file.endsWith(".json"))
  if (!inputs.length) throw Error("No profile for " + version)
  const groups = new Map()
  for (const file of inputs) {
    const data = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"))
    for (const [phase, row] of Object.entries(data.summary)) {
      if (phase === "cold") {
        row.bytesToImage = row.image - row.bytes
        if (row.load != null) row.bytesToLoad = row.load - row.bytes
      }
      if (phase === "switch") row.hot = median(row.turns.slice(1).map(turn => turn.image))
      if (!groups.has(phase)) groups.set(phase, [])
      groups.get(phase).push(row)
      csv.push([version, data.round, phase, ...header.slice(3).map(k => Number.isFinite(row[k]) ? round(row[k]) : "")].join(","))
    }
  }
  console.log("b" + version, inputs.length, "rounds")
  for (const [phase, rows] of groups) {
    const keys = header.slice(3).filter(k => rows.every(r => Number.isFinite(r[k])))
    const results = keys.map(k => k + "=" + round(median(rows.map(r => r[k]))))
    console.log(phase, ...results, "maxPeak=" + round(Math.max(...rows.map(r => r.peak))))
  }
}
if (versions.length) fs.writeFileSync(path.join(root, path.basename(series + "summary.csv")), csv.join("\n") + "\n")
