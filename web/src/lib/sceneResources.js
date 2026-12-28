export function splitCssRules(css) {
  const rules = []; let start = 0, depth = 0, quote = "", comment = false;
  for (let i = 0; i < css.length; i++) {
    const c = css[i], next = css[i + 1];
    if (comment) { if (c === "*" && next === "/") { comment = false; i++; } continue; }
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; continue; }
    if (c === "/" && next === "*") { comment = true; i++; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === "{") depth++;
    if (c === "}") depth--;
    if ((c === "}" && depth === 0) || (c === ";" && depth === 0)) {
      const rule = css.slice(start, i + 1).trim();
      if (rule && !/^\s*@(?:import|charset)\b/i.test(rule)) rules.push(rule);
      start = i + 1;
    }
  }
  if (depth !== 0 || quote || comment) throw new Error("预览样式不完整");
  return rules;
}

export async function publishSceneImage(src, sdk = window.mn) {
  if (!/^(data:|file:)/i.test(src || "")) return { url: src, key: null };
  const ui = await sdk.api("/ui-state");
  if (ui?.error || ui?.state?.immersive !== true) {
    await sdk.call("sceneRejected", {}).catch(() => {});
    throw new Error("已离开场景页面，图片传递已停止");
  }
  const result = await sdk.call("sceneMedia", /^file:/i.test(src) ? { file: src } : { dataUri: src });
  if (result?.error) throw new Error(result.error.message);
  if (!result?.key || result.url !== `/media/${result.key}`) throw new Error("图片传递失败");
  return result;
}

export function releaseSceneImages(keys, sdk = window.mn) {
  if (keys.length) sdk.call("sceneReleaseMedia", { keys }).catch(() => {});
}

export async function prepareSceneHtml(html, publish = publishSceneImage) {
  const pattern = /data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=\r\n]+/g;
  const text = String(html);
  const sources = [...new Set(text.match(pattern) || [])];
  const keys = [], replacements = new Map();
  if (!sources.length) return { html: text, keys };
  // Bound simultaneous large bridge payloads. Await both before releasing on error.
  try {
    for (let i = 0; i < sources.length; i += 2) {
      const results = await Promise.allSettled(sources.slice(i, i + 2).map(async src => {
        const media = await publish(src);
        keys.push(media.key);
        replacements.set(src, media.url);
      }));
      const failed = results.find(result => result.status === "rejected");
      if (failed) throw failed.reason;
    }
    return { html: text.replace(pattern, src => replacements.get(src)), keys };
  } catch (error) { releaseSceneImages(keys.filter(Boolean)); throw error; }
}

// A same-origin packaged frame already owns an allowed external stylesheet.
// Insert rules through CSSOM and apply attributes through element.style; no
// inline style/script tags, eval or data/blob frame URLs are required.
export function hydrateSceneDocument(doc, html, onImageError = () => {}, streaming = false) {
  const cssBlocks = [];
  const inert = String(html).replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (_all, css) => { cssBlocks.push(css); return ""; })
    .replace(/\sstyle\s*=/gi, " data-scene-style-text=");
  const source = new DOMParser().parseFromString(inert, "text/html");
  const css = cssBlocks.join("\n");
  source.querySelectorAll("script,style,link,base,iframe,object,embed,meta,form").forEach(node => node.remove());
  const styles = [];
  for (const node of [source.body, ...source.body.querySelectorAll("*")]) {
    for (const attr of [...node.attributes]) {
      if (/^on/i.test(attr.name) || /^(?:srcdoc|srcset)$/i.test(attr.name) || /^(?:javascript|data|file|blob):/i.test(attr.value.trim()) && /^(?:src|href)$/i.test(attr.name)) node.removeAttribute(attr.name);
    }
    if (node.hasAttribute("data-scene-style-text")) { styles.push(node.getAttribute("data-scene-style-text")); node.setAttribute("data-scene-style", String(styles.length - 1)); node.removeAttribute("data-scene-style-text"); }
  }
  const sheet = doc.getElementById("preview-styles")?.sheet;
  if (!sheet) throw new Error("预览样式资源未加载");
  if (!streaming || doc.__mnPreviewCss !== css) {
    while (sheet.cssRules.length) sheet.deleteRule(0);
    for (const rule of splitCssRules(css)) sheet.insertRule(rule, sheet.cssRules.length);
    doc.__mnPreviewCss = css;
  }
  doc.body.className = source.body.className;
  const card = streaming && doc.querySelector("article.card");
  const next = source.querySelector("article.card");
  if (card && next) {
    // The excerpt and continuation are produced by the same card serializer.
    // Keep unchanged rich blocks and the live figure when its ink arrives.
    let old = card.firstChild;
    for (const node of [...next.childNodes]) {
      if (!old) { card.append(node); continue; }
      const following = old.nextSibling;
      if (!old.isEqualNode(node)) {
        const img = old.matches?.("figure") && old.querySelector("img[data-preview-image]");
        const pending = node.matches?.("figure") && node.querySelector("img[data-preview-image]");
        if (img && pending && img.dataset.previewImage === pending.dataset.previewImage) {
          old.className = node.className;
          for (const canvas of old.querySelectorAll("canvas[data-preview-drawing]")) canvas.remove();
          for (const child of node.querySelectorAll("canvas")) old.append(child);
        } else old.replaceWith(node);
      }
      old = following;
    }
    while (old) { const next = old.nextSibling; old.remove(); old = next; }
  }
  else doc.body.innerHTML = source.body.innerHTML;
  const bodyStyle = source.body.getAttribute("data-scene-style");
  // The mounted controller owns overflow and viewport sizing across phases.
  if (!card) doc.body.style.cssText = bodyStyle === null ? "" : styles[Number(bodyStyle)];
  for (const node of doc.body.querySelectorAll("[data-scene-style]")) { node.style.cssText = styles[Number(node.dataset.sceneStyle)]; node.removeAttribute("data-scene-style"); }
  if (!streaming) for (const image of doc.images) image.addEventListener("error", () => onImageError(new Error("卡片图片读取失败")), { once: true });
  if (!streaming) doc.defaultView.__mnRenderDrawings();
}

// html2canvas reloads <link> sheets when cloning a document. Copy the live
// CSSOM rules as well, otherwise a scene OCR capture loses its card layout.
export function sceneCaptureOptions(doc) {
  if (!doc.getElementById("preview-styles")) return {};
  const rules = [...doc.getElementById("preview-styles").sheet.cssRules].map(rule => rule.cssText);
  return { onclone(cloned) {
    const sheet = cloned.getElementById("preview-styles")?.sheet;
    if (!sheet) throw new Error("截图样式资源未加载");
    while (sheet.cssRules.length) sheet.deleteRule(0);
    for (const rule of rules) sheet.insertRule(rule, sheet.cssRules.length);
    for (const node of cloned.querySelectorAll("[style]")) node.style.cssText = node.getAttribute("style");
  } };
}
