// node tests/build-addon-workbench.mjs dist/CardLink-vX.Y.Z.mnaddon [--internal]
// Load index.html and scene.html with a local WebView. window.result reports PASS/FAIL.
import assert from "node:assert/strict"
import { mkdtemp, writeFile, copyFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import AdmZip from "adm-zip"

const zip = new AdmZip(process.argv[2])
const internal = process.argv.includes("--internal")
const dir = await mkdtemp(join(tmpdir(), "cardlink-workbench-"))
const read = name => {
  const text = zip.readAsText(name)
  assert.ok(text.length > 0, name)
  return text
}
assert.equal(!!zip.getEntry("web-dist/harness-ui.css"), internal)
for (const name of ["web-dist/app.js", "AnswerMatcherCore.js"]) {
  const text = read(name)
  for (const command of ["setDebugMode", "exportRuntimeLog"]) assert.ok(text.includes(command), command)
  for (const command of ["harnessCall","testTelemetryConnectivity","setReviewAlgorithm","setDebugUpdateDownloads"]) {
    assert.equal(text.includes(command), internal, name + " " + command)
  }
  assert.doesNotMatch(text, /preview-only-/)
}
for (const file of ["app.js","app.css","host-policy.js","annotation-client.js","card-menu.js","card-command-surface.js","scene-entry.js","boot.js",...(internal ? ["harness-ui.css"] : [])]) {
  await writeFile(join(dir,file), read("web-dist/" + file))
}
for (const [entry, page, script] of [["web-dist/index.html","index.html","addon-workbench-browser.js"],["index.html","scene.html","addon-scene-browser.js"]]) {
  const html = read(entry)
  assert.equal(html.includes("harness-ui.css"), internal)
  await copyFile(new URL(script,import.meta.url), join(dir,script))
  const mount = page === "scene.html" ? "<head>" : "<body>"
  await writeFile(join(dir,page), html.replaceAll("/pkg/web-dist/","./").replace(mount,`${mount}<script>window.internal=${internal};window.onerror=m=>window.result="FAIL "+m</script><script src="${script}"></script>`))
}
console.log(dir)
