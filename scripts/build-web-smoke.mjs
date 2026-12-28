// 渲染冒烟测试专用：把 web 面板打成可在 Node 里 require 的 CJS bundle。
// CSS 与纯 DOM 侧效脚本替换为空模块；react/react-dom 保持 external，
// 让测试里的 react-dom/server 与 bundle 共享同一份 React 实例。
import esbuild from "esbuild"
import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const outfile = join(root, "output", "web-smoke.cjs")

const stub = {
  name: "web-smoke-stubs",
  setup(build) {
    const empty = () => ({ contents: "module.exports = {}", loader: "js" })
    build.onResolve({ filter: /^html2canvas$/ }, () => ({ path: "html2canvas", namespace: "web-smoke-stub" }))
    build.onLoad({ filter: /.*/, namespace: "web-smoke-stub" }, () => ({ contents: "module.exports = async function html2canvasStub() { return {}; }", loader: "js" }))
    // Node 不执行样式，入口及依赖内的 CSS 都沿用原空模块。
    build.onResolve({ filter: /\.css$/ }, () => ({ path: join(root, "web/src/ui/smoke-stub.css") }))
    build.onLoad({ filter: /\.css$/ }, empty)
    build.onLoad({ filter: /(^|[\\/])(ui-alignment|ui-redesign|mnBridge|previewBridge)\.js$/ }, empty)
    // Phosphor/SF 图标经 Vite 的 ?raw 约定导入 SVG；Node bundle 里按文本内联。
    // 按文件绝对路径解析带 ?raw 的图标资源。
    build.onResolve({ filter: /^@phosphor-icons\/core\// }, args => ({
      path: join(root, "node_modules", args.path),
      namespace: "file"
    }))
    build.onLoad({ filter: /\.svg(\?raw)?$/ }, args => ({
      contents: readFileSync(args.path.replace(/\?raw$/, ""), "utf8"),
      loader: "text"
    }))
  }
}

mkdirSync(dirname(outfile), { recursive: true })
await esbuild.build({
  // 两个入口共用一份组件和上下文，避免逐个 require 依赖或加载两份 assistant-ui。
  stdin: {
    contents: 'export * from "./main.jsx"; export * as agentSmoke from "./agent-smoke-entry.jsx"',
    resolveDir: join(root, "web/src"),
    sourcefile: "web-smoke-entry.js"
  },
  bundle: true,
  alias: { "@": join(root, "web", "src") },
  format: "cjs",
  platform: "node",
  loader: { ".png": "dataurl" },
  jsx: "automatic",
  external: ["react", "react-dom"],
  outfile,
  plugins: [stub],
  logLevel: "warning"
})
console.log(`web smoke bundle written to ${outfile}`)
