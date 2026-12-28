import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import vm from "node:vm"
import { deployment, directChanges, markBoot, runtimeHashes, checkRuntimeHashes } from "../scripts/cardlink-mac.mjs"

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "cardlink-sync-"))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const target = path.join(base, "installed")
  fs.mkdirSync(path.join(target, "web-dist"), { recursive: true })
  const put = (name, value) => fs.writeFileSync(path.join(target, name), value)
  const get = name => fs.readFileSync(path.join(target, name), "utf8")
  put("mnaddon.json", JSON.stringify({ title: "CardLink", version: "1", addonid: "marginnote.extension.mn4-answer-matcher" }))
  put("main.js", "var v = 1")
  put("web-dist/boot.js", "var b = 1")
  return { put, get, target, apply: deployment(target, path.join(base, "backup"), "1") }
}
const change = new Map([["main.js", Buffer.from("var v = 2")]])
test("dry-run, idempotent edits and restore to first baseline", t => {
  const { apply, get } = fixture(t)
  assert.deepEqual(apply(change, { dry: true }), ["main.js"])
  assert.equal(get("main.js"), "var v = 1")
  assert.deepEqual(apply(change), ["main.js"])
  assert.deepEqual(apply(change), [])
  apply(new Map([["main.js", Buffer.from("var v = 3")]]))
  apply(null, { restore: true })
  assert.equal(get("main.js"), "var v = 1")
})
test("preflight rejects invalid code, foreign paths, wrong identity and external changes", t => {
  const { apply, get, put } = fixture(t)
  assert.throws(() => apply(new Map([...change, ["web-dist/boot.js", Buffer.from("var =")]])), SyntaxError)
  assert.equal(get("main.js"), "var v = 1")
  assert.throws(() => apply(new Map([["../other", Buffer.from("1")]])), /清单/)
  apply(change)
  put("main.js", "var outside = true")
  assert.throws(() => apply(null, { restore: true }), /外部修改/)
  put("mnaddon.json", "{}")
  assert.throws(() => apply(change), /不匹配/)
})
test("second file write fails, first rolls back", t => {
  const { apply, get } = fixture(t)
  const rename = fs.renameSync
  t.mock.method(fs, "renameSync", (from, to) => {
    if (to.endsWith("installed/web-dist/boot.js")) throw Error("write failure")
    return rename(from, to)
  })
  assert.throws(() => apply(new Map([...change, ["web-dist/boot.js", Buffer.from("var b = 2")]])), /write failure/)
  assert.equal(get("main.js"), "var v = 1")
  assert.equal(get("web-dist/boot.js"), "var b = 1")
})
test("boot marker logs only revision and elapsed time, bundled edits need compiler", () => {
  const logs = [], attrs = {}
  const context = { window: {}, document: { readyState: "complete", documentElement: {
    setAttribute: (k, v) => { attrs[k] = v }
  } }, console: { info: msg => logs.push(msg) } }
  vm.runInNewContext(markBoot(Buffer.from("window.ready = true")).toString(), context)
  assert.equal(context.window.ready, true)
  assert.match(attrs["data-cardlink-dev"], /^[0-9a-f]{12}$/)
  assert.equal(logs.length, 1)
  assert.ok(logs[0].includes(attrs["data-cardlink-dev"]))
  assert.equal(directChanges(".", ["web/src/main.jsx"]), null)
  assert.deepEqual([...directChanges(".", ["web/host-policy.js"]).keys()], ["host-policy.js", "web-dist/host-policy.js"])
})

test("verified runtime rejects altered and missing hashes before deployment", () => {
  const hashes = runtimeHashes(change)
  assert.equal(checkRuntimeHashes(change, hashes), change)
  assert.throws(() => checkRuntimeHashes(change, {}), /构建文件已改变/)
  const altered = new Map([["main.js", Buffer.from("var v = 3")]])
  assert.throws(() => checkRuntimeHashes(altered, hashes), /构建文件已改变/)
})
