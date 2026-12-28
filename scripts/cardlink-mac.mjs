// Local development only. This script never starts MarginNote or changes its settings.
import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import { createHash, randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { Script } from "node:vm"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const id = "marginnote.extension.mn4-answer-matcher"
const installed = path.join(os.homedir(), "Library/Containers/QReader.MarginStudy.easy/Data/Library/MarginNote Extensions", id)
const output = path.join(root, "output/mac-dev")
const built = path.join(output, "CardLink")
const direct = new Map([
  ...["main.js", "WebAddon.js", "SceneMedia.js", "SceneWorkbench.js", "WebBridgeCommands.js",
    "WebPanelController.js", "ui-constants.js"].map(name => ["rails-native/" + name, [name]]),
  ...["boot.js", "annotation-client.js", "scene-entry.js", "card-menu.js", "preview.css",
    "preview.html"].map(name => ["web/" + name, ["web-dist/" + name]]),
  ["web/host-policy.js", ["host-policy.js", "web-dist/host-policy.js"]],
  ["web/scene-index.html", ["index.html"]]
])
const files = [...new Set([...Array.from(direct.values()).flat(), "AnswerMatcherCore.js",
  ...["index.html", "app.js", "app.css", "harness-ui.css", "preview-runtime.js",
    "card-command-surface.js", "vendor/pdf-jpeg-writer.js", "vendor/pdf-export-runtime.js",
    "vendor/html2canvas.min.js", "vendor/katex.min.css"].map(name => "web-dist/" + name)])]
const digest = bytes => createHash("sha256").update(bytes).digest("hex")
const json = file => JSON.parse(fs.readFileSync(file, "utf8"))

function verify(dir, version) {
  const m = json(path.join(dir, "mnaddon.json"))
  if (m.addonid !== id || m.title !== "CardLink" || m.version !== version)
    throw Error("CardLink 身份或版本不匹配，已停止")
}
function read(dir, name) {
  const file = path.join(dir, name)
  if (!fs.lstatSync(file).isFile() || fs.realpathSync(file) !== path.join(fs.realpathSync(dir), name))
    throw Error("拒绝链接或非文件 " + name)
  return fs.readFileSync(file)
}
function replace(file, bytes) {
  const tmp = file + ".dev-" + randomUUID()
  try {
    fs.writeFileSync(tmp, bytes, { flag: "wx" })
    fs.renameSync(tmp, file)
  } finally { fs.rmSync(tmp, { force: true }) }
}
export function deployment(target, state, version) {
  if (fs.lstatSync(target).isSymbolicLink()) throw Error("拒绝链接目录")
  const journal = path.join(state, "changes.json")
  return function apply(changes, { dry = false, restore = false } = {}) {
    verify(target, version)
    const saved = fs.existsSync(journal) ? json(journal) : { version, target, entries: {} }
    if (saved.target !== target || saved.version !== version) throw Error("备份与目标不匹配")
    const updates = []
    for (const name of restore ? Object.keys(saved.entries) : changes.keys()) {
      if (!files.includes(name)) throw Error("不在运行文件清单中 " + name)
      const old = read(target, name)
      const entry = saved.entries[name]
      const original = entry ? read(state, name) : old
      if (entry && digest(original) !== entry.original) throw Error("备份损坏 " + name)
      if (entry && ![entry.last, entry.original, entry.pending].includes(digest(old)))
        throw Error("检测到外部修改，已停止 " + name)
      const next = restore ? original : changes.get(name)
      if (old.equals(next)) continue
      if (!restore) {
        if (!next.length || next.includes(0)) throw Error("空文件或含 NUL " + name)
        if (name.endsWith(".js")) new Script(next.toString(), { filename: name })
      }
      updates.push({ name, old, next, original })
    }
    const names = updates.map(u => u.name)
    if (dry || (!updates.length && !restore)) return names
    fs.mkdirSync(state, { recursive: true })
    const persist = () => replace(journal, JSON.stringify(saved, null, 2))
    for (const { name, old, next, original } of updates) {
      const dest = path.join(state, name)
      if (!saved.entries[name]) {
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        replace(dest, original)
      }
      saved.entries[name] = { original: digest(original), last: digest(old), pending: digest(next) }
    }
    persist()
    const written = []
    try {
      for (const item of updates) {
        const { name, old, next } = item
        if (!read(target, name).equals(old)) throw Error("同步期间文件变化 " + name)
        replace(path.join(target, name), next)
        written.push(item)
        if (!read(target, name).equals(next)) throw Error("回读失败 " + name)
      }
    } catch (error) {
      for (const { name, old, next } of written.reverse()) {
        if (read(target, name).equals(next)) replace(path.join(target, name), old)
      }
      throw error
    }
    if (restore) fs.rmSync(journal, { force: true })
    else {
      for (const { name } of updates) {
        const entry = saved.entries[name]
        if (entry.pending) { entry.last = entry.pending; delete entry.pending }
      }
      persist()
    }
    return names
  }
}

export function bundle(dir, version) {
  verify(dir, version)
  return new Map(files.map(name => [name, read(dir, name)]))
}
// Capture the exact runtime bytes checked by the developer build. The manifest
// is outside the bundle so an interrupted copy cannot be mistaken for a ready build.
export function runtimeHashes(updates) {
  return Object.fromEntries([...updates].map(([name, bytes]) => [name, digest(bytes)]))
}
export function checkRuntimeHashes(updates, hashes) {
  for (const [name, bytes] of updates) {
    if (hashes[name] !== digest(bytes)) throw Error("构建文件已改变，请重新验证 " + name)
  }
  return updates
}

export function checkedBundle(dir, version, hashes) {
  return checkRuntimeHashes(bundle(dir, version), hashes)
}
export function directChanges(base, paths) {
  const updates = new Map()
  for (const source of paths) {
    if (!direct.has(source)) return null
    for (const dest of direct.get(source)) updates.set(dest, read(base, source))
  }
  return updates
}
// Only development copies receive the marker. No notes, URLs or network traffic.
export function markBoot(bytes) {
  const revision = digest(bytes).slice(0, 12)
  const marker = `
;(function () {
  var start = window.__MN_BOOT_STARTED_AT__ || Date.now();
  function report() {
    var ms = Date.now() - start;
    document.documentElement.setAttribute("data-cardlink-dev", "${revision}");
    console.info("[CardLink dev] boot ${revision} window.load " + ms + "ms");
  }
  if (document.readyState === "complete") report();
  else window.addEventListener("load", report, { once: true });
})();
`
  return Buffer.concat([bytes, Buffer.from(marker)])
}
async function build() {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["build.mjs", "--mac-dev"], { cwd: root, stdio: "inherit" })
    child.on("error", reject)
    child.on("exit", code => code === 0 ? resolve() : reject(Error("构建失败，未同步")))
  })
}
async function main() {
  const mode = process.argv[2] || "status"
  const pkg = json(path.join(root, "package.json"))
  if (pkg.mnChannel !== "stable") throw Error("仅支持 stable 身份")
  const version = pkg.version
  const apply = deployment(installed, path.join(output, "backup", version), version)
  verify(installed, version)
  if (mode === "status") {
    console.log("CardLink", version, installed)
    const dist = path.join(root, "dist/CardLink")
    if (fs.existsSync(path.join(dist, "mnaddon.json"))) {
      console.log("与 dist/CardLink 的差异", apply(bundle(dist, version), { dry: true }))
    } else console.log("未找到 dist/CardLink，跳过旧构建对比")
    try { fs.accessSync(installed, fs.constants.W_OK); console.log("目录可写") }
    catch { console.log("当前进程没有目录写权限") }
    return
  }
  if (mode === "restore") {
    console.log("已恢复", apply(new Map(), { restore: true }))
    return
  }
  if (!["watch", "sync", "apply", "probe"].includes(mode)) throw Error("status | watch | sync | apply | probe | restore")
  fs.accessSync(installed, fs.constants.W_OK)
  const boot = "web-dist/boot.js"
  if (mode === "probe") {
    const original = read(installed, boot)
    if (original.includes("data-cardlink-dev")) return console.log("已有启动标记")
    console.log("启动标记", digest(original).slice(0, 12), apply(new Map([[boot, markBoot(original)]])))
    return
  }
  async function sync(paths) {
    let updates = paths.length ? directChanges(root, paths) : null
    if (mode === "apply") {
      updates = checkedBundle(built, version, json(path.join(output, "verified.json")))
      if (process.argv.includes("--dashboard-only")) {
        const selected = ["AnswerMatcherCore.js", "web-dist/app.js", boot]
        updates = new Map(selected.map(name => [name, updates.get(name)]))
      }
    } else if (!updates) { await build(); updates = bundle(built, version) }
    if (updates.has(boot)) updates.set(boot, markBoot(updates.get(boot)))
    const names = apply(updates)
    console.log(new Date().toLocaleTimeString(), names.length ? names : "无变化")
    if (names.length) console.log(names.some(n => !n.startsWith("web-dist/"))
      ? "原生或场景入口变更，需重新加载插件或重启 MarginNote" : "请重新加载面板，确认新资源已生效")
  }
  if (mode === "sync" || mode === "apply") return sync([])
  let active = false, timer
  const pending = new Set()
  async function flush() {
    if (active) return
    active = true
    try {
      while (pending.size) {
        const paths = [...pending]
        pending.clear()
        try { await sync(paths) } catch (e) { console.error(e.message) }
      }
    } finally { active = false }
  }
  const folders = ["src", "rails-native", "web", "cardlink-harness/src"]
  const accepts = name => /\.(?:[cm]?js|jsx|tsx?|css|html)$/.test(name) && !name.startsWith("web/output/")
  function queue(name) {
    pending.add(name)
    clearTimeout(timer)
    timer = setTimeout(flush, 350)
  }
  const watchers = []
  let polling = false
  async function fallback(error) {
    if (polling) return
    polling = true
    for (const watcher of watchers) watcher.close()
    console.warn("系统监听不可用，切换为低频扫描", error.code)
    let previous
    async function scan() {
      const current = new Map()
      async function walk(dir) {
        if (dir === "web/output" || dir.endsWith("/node_modules")) return
        for (const item of await fs.promises.readdir(path.join(root, dir), { withFileTypes: true })) {
          const name = dir + "/" + item.name
          if (item.isDirectory()) await walk(name)
          if (item.isFile() && accepts(name)) {
            const stat = await fs.promises.stat(path.join(root, name))
            current.set(name, stat.mtimeMs + ":" + stat.size)
          }
        }
      }
      for (const folder of folders) await walk(folder)
      if (previous) {
        for (const [name, stamp] of current) if (previous.get(name) !== stamp) queue(name)
        for (const name of previous.keys()) if (!current.has(name)) queue(name)
      } else console.log("扫描基线已就绪")
      previous = current
    }
    async function tick() {
      try { await scan() } catch (e) { console.error(e.message) }
      setTimeout(tick, 3000)
    }
    await tick()
  }
  try {
    for (const folder of folders) {
      const watcher = fs.watch(path.join(root, folder), { recursive: true }, (_, file) => {
        if (file && accepts(folder + "/" + file)) queue(folder + "/" + file)
      })
      watchers.push(watcher)
      watcher.on("error", fallback)
    }
  } catch (error) { await fallback(error) }
  console.log("监听已启动，仅同步保存后的改动。Ctrl+C 停止。")
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch(e => { console.error(e.message); process.exitCode = 1 })
