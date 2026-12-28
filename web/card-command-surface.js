import { createSceneCommandTransport, createSceneTransport } from './src/lib/sceneTransport.js';

// Commands share a short-lived scene connection. Only the fallback needs UI.
window.CardLinkCommandSurface = {
  async connect(sdk, sceneStatus = {}) {
    const api = async (path, options = {}) => {
      const opts = { ...options }
      if (opts.body) { opts.headers = { "Content-Type": "application/json" }; opts.body = JSON.stringify(opts.body) }
      return (await fetch("/bridge/v1" + path, opts)).json()
    }
    const transport = createSceneTransport(sdk, window, window.fetch.bind(window), window.CardLinkHostPolicy,
      window.createCardLinkAnnotationClient({ api }))
    window.addEventListener("mn:openHandwriting", async ({ detail }) => {
      const reply = { requestId: detail.requestId }
      try { reply.result = await transport.send("openMistakeHandwriting", { recordId: detail.recordId }) }
      catch (error) { reply.error = error.message || String(error) }
      await sdk.call("handwritingReply", reply)
    })
    window.addEventListener("cardlink:annotation-saved", event => sdk.call("annotationSaved", event.detail))
    // Older loaded native controllers only implement bridgeReady. They already
    // show the panel. New controllers can prove delivery without presenting UI.
    let mini = true
    if (sceneStatus.supportsProbe) {
      const receipt = await new Promise((resolve, reject) => {
        const finish = value => {
          clearTimeout(timer)
          window.removeEventListener("mn:bridgeProbe", received)
          resolve(value)
        }
        const received = event => finish({ mini: !!event.detail?.mini })
        const timer = setTimeout(() => finish(null), 900)
        window.addEventListener("mn:bridgeProbe", received)
        // The event may arrive after an empty synchronous acknowledgement.
        // Never treat that acknowledgement as a missing scene permission.
        sdk.call("bridgeProbe", {}).then(reply => {
          if (reply?.error || reply?.accepted === false) {
            reject(new Error(reply?.error?.message || "场景连接被拒绝"))
            finish(null)
          }
        }, () => finish(null))
      })
      if (!receipt) {
        const fallback = await sdk.call("bridgeNeedsWindow", {})
        if (!fallback?.shown) throw new Error(fallback?.error?.message || "无法打开场景小窗，请检查当前场景授权")
      }
      mini = receipt?.mini ?? true
    }
    if (mini) {
      sdk.mode("mini")
      sdk.size(1, 54)
    }
    let sizePreferences
    try {
      const presets = window.localStorage.getItem("cardlink.scene.sizePresets")
      const defaultSize = window.localStorage.getItem("cardlink.scene.defaultSizePreset")
      if (presets || defaultSize) sizePreferences = { presets, defaultSize }
    } catch { /* Optional on hosts without persistent scene storage. */ }
    const ack = await sdk.call("bridgeReady", { sizePreferences })
    if (!ack?.ready) throw new Error("场景小窗未获授权")
  },
  install(sdk, ready) {
    let active = false, transport;
    const inWorkbench = () => window.__MN_WORKBENCH_MOUNTING__ === true;
    const root = document.getElementById('root');
    let surface;
    function show(message, failed = false) {
      const compact = !inWorkbench();
      active = compact;
      if (!surface) {
        surface = document.createElement('div');
        surface.setAttribute('role', 'status');
        surface.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;gap:8px;padding:8px 12px;background:#fafafa;color:#333;font:13px system-ui;box-sizing:border-box;overflow:auto';
        document.body.appendChild(surface);
      }
      if (compact) root.hidden = true;
      else surface.style.cssText = "position:fixed;left:16px;bottom:60px;z-index:2147483647;display:flex;gap:8px;padding:10px 14px;max-width:calc(100vw - 32px);background:#fff;color:#333;border:1px solid #dce2eb;border-radius:12px;box-shadow:0 4px 18px #0002;font:13px system-ui";
      surface.replaceChildren();
      const text = document.createElement('span'); text.textContent = message;
      text.style.cssText = 'flex:1;overflow-wrap:anywhere'; surface.appendChild(text);
      if (failed) {
        const close = document.createElement('button'); close.textContent = '关闭';
        close.onclick = () => { if (compact) return sdk.call('sceneClose', {}); surface.remove(); surface = null; }; surface.appendChild(close);
      }
      if (compact) { sdk.mode('mini'); sdk.size(240, failed ? 100 : 64); }
    }
    window.addEventListener("mn:bridgeIdle", () => {
      active = false
      surface?.remove()
      surface = null
      root.hidden = false
      sdk.mode("mini")
      sdk.size(1, 54)
    })
    window.CardLinkCardMenu.listen(async payload => {
      if (!inWorkbench()) show(payload.id === 'findAnswer' ? '正在查找答案…' : '正在打开卡片侧边反馈…');
      try {
        await ready;
        await sdk.call('sceneCommandReady', {});
        transport ||= createSceneCommandTransport(sdk, window, window.fetch.bind(window), window.CardLinkHostPolicy, 'card-menu-',
          (command, target) => command === 'cardMenuCommand' && target?.id === 'markMistake' ? null : 60000);
        await transport.send('cardMenuCommand', payload);
      } catch (error) { show(error.message || String(error), true); throw error; }
    }, () => active ? sdk.call('sceneClose', {}) : undefined);
    return { active: () => active, restoreWorkbench() { active = false; root.hidden = false; if (surface) { surface.remove(); surface = null; } } };
  }
};
