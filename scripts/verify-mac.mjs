// Publish only the checked development files. Keep restore data outside the copy.
import fs from "node:fs"
import path from "node:path"
import { bundle, runtimeHashes, checkedBundle } from "./cardlink-mac.mjs"

const root = fs.realpathSync(process.argv[2])
const pkg = dir => JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"))
const { version, mnChannel } = pkg(root)
if (mnChannel !== "stable" || pkg(".").version !== version) throw Error("项目版本或渠道不匹配")
const src = "output/mac-dev/CardLink"
const hashes = runtimeHashes(bundle(src, version))
const out = path.join(root, "output/mac-dev")
const dst = path.join(out, "CardLink")
const ready = path.join(out, "verified.json")
fs.mkdirSync(out, { recursive: true })
fs.rmSync(ready, { force: true })
for (const name of ["mnaddon.json", ...Object.keys(hashes)]) {
  const file = path.join(dst, name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.copyFileSync(path.join(src, name), file)
}
checkedBundle(dst, version, hashes)
fs.writeFileSync(ready, JSON.stringify(hashes, null, 2), { flag: "wx" })
console.log("已核对开发构建", version, Object.keys(hashes).length, "个文件", dst)
