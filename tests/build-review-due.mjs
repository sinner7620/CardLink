// node tests/build-review-due.mjs, then open the printed file in a WebView.
// The page title and window.result report PASS/FAIL. Use #baseline on old code.
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { build } from "vite"

const outDir = await mkdtemp(resolve(tmpdir(), "review-due-"))
await build({
  configFile: "web/vite.config.js",
  build: { outDir, lib: { entry: resolve("tests/review-due-browser.js") } }
})
const file = resolve(outDir, "index.html")
await writeFile(file, `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="app.css"><div id="root"></div>
<script>
window.__MN_FULL_UI_PREVIEW__ = true
window.onerror = message => document.title = window.result = "FAIL " + message
</script><script src="app.js"></script>`)
console.log(pathToFileURL(file).href)
