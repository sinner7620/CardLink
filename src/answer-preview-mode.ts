import { appendToHtmlBody } from "./html-utils"

export type AnswerPreviewMode = "custom" | "native"

// WebKit may reconfigure the underlying scroll view when a document finishes
// loading. Keep the limits on this reader only, never on the workbench.
export function configureReadingZoom(view: any) {
  const scroll = view.scrollView
  if (!scroll) return
  scroll.scrollEnabled = true
  try { scroll.maximumZoomScale = 3 } catch { /* Older hosts use viewport limits. */ }
  try { scroll.minimumZoomScale = .6 } catch { /* Older hosts use viewport limits. */ }
}

export function readingZoomRequest(view: any, url: string) {
  if (!url.startsWith("cardlink-reader://")) return false
  const action = url.slice("cardlink-reader://".length).split(/[/?]/)[0]
  if (!["in", "out", "reset"].includes(action)) return true
  const scroll = view.scrollView
  if (!scroll?.scrollEnabled) return true
  const delta = action === "in" ? .1 : -.1
  const scale = action === "reset" ? 1 : Math.max(.6, Math.min(3, (Number(scroll.zoomScale) || 1) + delta))
  if (typeof scroll.setZoomScaleAnimated === "function") scroll.setZoomScaleAnimated(scale, false)
  else scroll.zoomScale = scale
  return true
}

let readingDelegate: any
function installReadingDelegate(view: any) {
  if (typeof JSB === "undefined" || !JSB.defineClass) return
  if (!readingDelegate) {
    const Delegate = JSB.defineClass("CardLinkReadingDelegate : UIViewController <UIWebViewDelegate>", {
      webViewDidFinishLoad(view: any) { configureReadingZoom(view) },
      webViewShouldStartLoadWithRequestNavigationType(web: any, request: any) {
        return !readingZoomRequest(web, String(request.URL().absoluteString()))
      }
    }, {})
    readingDelegate = Delegate.new()
  }
  view.delegate = readingDelegate
}

// The wheel shortcut only requests a UIScrollView zoom. No page transforms,
// gesture capture or custom inertia. Keep native pinch and ordinary scrolling.
const readerScript = `<script>(function(){
  var card=document.querySelector('.card');
  if(!card)return;
  var pending=0;
  function request(action){window.location.href='cardlink-reader://'+action}
  window.addEventListener('wheel',function(e){
    if(!(e.metaKey||e.ctrlKey)||!e.deltaY||e.defaultPrevented)return;
    e.preventDefault();
    if(pending)return;
    pending=requestAnimationFrame(function(){pending=0;request(e.deltaY<0?'in':'out')});
  },{passive:false});
  var ink=card.querySelectorAll('canvas[data-node-frame],canvas[data-ink-fit]');
  if(!ink.length)return;
  function inset(){
    var rect=card.getBoundingClientRect(),left=0,top=0;
    ink.forEach(function(el){
      var b=el.getBoundingClientRect();
      if(b.width&&b.height){left=Math.max(left,rect.left-b.left);top=Math.max(top,rect.top-b.top)}
    });
    card.style.position='relative';
    card.style.left=Math.ceil(left)+'px';
    document.body.style.paddingTop=Math.ceil(top)+'px';
  }
  inset();
  if(window.ResizeObserver){
    var observer=new ResizeObserver(inset);
    ink.forEach(function(el){observer.observe(el)});
    observer.observe(card);
  }
})();</script>`

/** Legacy mode arguments use the same native reading gestures.
 * Keep unrelated media rendering and comment persistence intact.
 */
export function answerPreviewDocument(html: string, _mode: AnswerPreviewMode = "native"): string {
  const document = html.replace(/<script id="cardlink-preview-runtime">[\s\S]*?<\/script>/, "")
  return appendToHtmlBody(document, readerScript + `<script>(()=>{const h=document.querySelector('[data-bound-handwriting]:not([data-bound-handwriting="always"])');if(!h)return;const b=document.createElement('button');b.type='button';b.dataset.answerBoundToggle='';const update=()=>{b.textContent=h.hidden?'显示脑图手写':'隐藏脑图手写';b.setAttribute('aria-expanded',String(!h.hidden))};b.onclick=()=>{h.hidden=!h.hidden;update()};update();h.before(b)})();</script>`)
}

export function loadAnswerPreview(view: any, html: string, _mode: AnswerPreviewMode = "native", decorate?: (document: string) => string): void {
  view.scalesPageToFit = true
  configureReadingZoom(view)
  installReadingDelegate(view)
  const document = answerPreviewDocument(html)
  view.loadHTMLStringBaseURL(decorate ? decorate(document) : document, null)
}
