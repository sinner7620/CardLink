// Synthetic host only. Exercise the packaged scene entry without accessing a device.
const calls = []
const scenario = location.hash.slice(1)
const mini = ["mini","lost","legacy"].includes(scenario)
let presented = false
window.fetch = async path => ({ json: async () => {
  if (path === "/bridge/v1/ui-state") return { state: { immersive: true } }
  if (path === "/bridge/v1/immersive/template") return { available:true,template:{id:"sample"},excerptTools:{tools:[{index:3}]} }
  throw Error("意外请求 " + path)
} })
window.mn = {
  on(event, handler) {
    if (event !== "cardCommand" || scenario !== "menu") return
    handler({ id: "markMistake", noteID: "a" })
    handler({ id: "markMistake", noteID: "a" })
    handler({ id: "findAnswer" })
    handler({ id: "findAnswer", noteid: "b" })
  }, mode(mode) { calls.push(mode) }, size(width) { calls.push(width) },
  api: async () => scenario === "mini" && !presented ? null : ({ state: { immersive:true } }),
  async call(name, data) {
    calls.push(name)
    if (scenario === "menu" && name === "bridgeRequest") {
      calls.push([data.command, data.payload.id, data.payload.noteID])
      setTimeout(() => window.dispatchEvent(new CustomEvent("mn:bridgeResponse", { detail: { requestId: data.requestId, payload: {} } })), 5)
      return { accepted: true }
    }
    if (scenario === "menu" && name === "sceneClose") {
      const ok = JSON.stringify(calls.filter(Array.isArray)) === JSON.stringify([
        ["cardMenuCommand", "markMistake", "a"], ["cardMenuCommand", "findAnswer", "b"]
      ]) && !calls.includes("workspace") && !document.querySelector('script[src$="/app.js"]')
      window.result = (ok ? "PASS " : "FAIL ") + JSON.stringify(calls)
      return {}
    }
    if (name === "hostInfo") return {version:"5.1.0"}
    if (name === "sceneReady") return {enabled:true,bridgeOnly:true,supportsProbe:scenario !== "legacy"}
    if (name === "bridgeNeedsWindow") { presented = true; return {shown:true} }
    if (name === "bridgeProbe") {
      if (scenario === "denied") return {error:{message:"拒绝授权"}}
      if (scenario !== "lost") setTimeout(()=>window.dispatchEvent(new CustomEvent("mn:bridgeProbe",{detail:{mini:presented}})),30)
      return undefined
    }
    if (name === "bridgeReady") {
      if (scenario !== "menu") setTimeout(() => window.dispatchEvent(new CustomEvent("mn:clipperToolsRead",{detail:{requestId:"probe"}})),10)
      return {ready:true}
    }
    if (name === "clipperToolsReply") {
      const ok = data.requestId === "probe" && data.result?.template?.id === "sample" && calls.includes("mini") === mini && calls.includes(1) === mini &&
        !calls.includes("workspace") && !document.querySelector('script[src$="/app.js"]')
      window.result = (ok ? "PASS " : "FAIL ") + JSON.stringify(calls)
    }
    if (name === "sceneRejected") window.result = scenario === "denied" && !calls.includes("bridgeReady") && !presented ? "PASS 拒绝授权" : "FAIL " + JSON.stringify(data)
    return {}
  }
}
