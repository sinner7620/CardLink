import { UI_COLORS } from "./ui-tokens"

type Frame = { x:number; y:number; width:number; height:number }
type Dock = {
  host:any; view:any; delegate:any; owner:string; bounds:Frame; frame:Frame
  dragging:boolean; loaded:boolean; model:string; revision:number
}
const docks = new WeakMap<object,Dock>()
let Delegate:any

// Only this dedicated control view can route actions back to the workbench.
// Note content runs in a different WebView with a different delegate.
export const dockDocument = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
<style>
*{box-sizing:border-box}html,body{margin:0;overflow:hidden;background:transparent;font:600 12px -apple-system,sans-serif;color:#30343c;-webkit-user-select:none}
body{height:100vh;display:flex;align-items:center;justify-content:center;gap:3px;background:rgba(248,249,252,.94);border:1px solid #d9dce2;border-radius:22px}
button{display:flex;align-items:center;justify-content:center;gap:4px;position:relative;flex:none;border:0;padding:0;border-radius:22px;background:transparent;font:inherit;white-space:nowrap;color:inherit;cursor:pointer}
button:active{opacity:.62}button:disabled{opacity:.45}.active{color:${UI_COLORS.accent};background:rgba(14,141,253,.12)}
.star{color:${UI_COLORS.level2}}.remove{color:${UI_COLORS.level0}}.confirm{background:rgba(255,59,48,.14)}
svg{width:18px;height:18px;flex:none}select{position:absolute;inset:0;width:100%;height:100%;opacity:0}
</style><body><script>
window.setDock=function(model,revision){
  document.body.style.flexDirection=model.vertical?'column':'row';
  document.body.textContent='';
  model.items.forEach(function(item,i){
    var button=document.createElement(item.options?'label':'button');
    button.setAttribute('aria-label',item.label);
    button.style.width=item.width+'px';button.style.height=item.height+'px';
    button.className=item.state;
    button.disabled=item.disabled;
    var url='cardlink-dock://action/'+revision+'/'+i;
    if(item.options){
      button.style.cssText+=';position:relative;display:grid;place-items:center';
      button.textContent=String(item.selected+1);
      var select=document.createElement('select');
      select.setAttribute('aria-label',item.label);
      item.options.forEach(function(text,index){select.add(new Option(text,index))});
      select.selectedIndex=item.selected;
      select.onchange=function(){location.href=url+'/'+select.selectedIndex};
      button.appendChild(select);
    }else{
      if(item.path){
        var svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        svg.setAttribute('viewBox','0 0 24 24');
        svg.setAttribute('fill',item.state==='star'?'currentColor':'none');
        svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');
        svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
        var path=document.createElementNS(svg.namespaceURI,'path');
        path.setAttribute('d',item.path);svg.appendChild(path);button.appendChild(svg);
      }
      button.appendChild(document.createTextNode(item.text||(!item.path?item.label:'')));
      button.onclick=function(){location.href=url};
    }
    document.body.appendChild(button);
  });
};
</script></body>`

function update(dock:Dock) {
  if (dock.loaded) dock.view.evaluateJavaScript(`window.setDock(${dock.model},${dock.revision})`, null)
}

function notify(dock:Dock, action:object) {
  const detail = JSON.stringify({ owner:dock.owner, ...action })
  dock.host.evaluateJavaScript(`window.dispatchEvent(new CustomEvent('cardlink:detail-tool',{detail:${detail}}))`, null)
}

function makeDelegate() {
  if (!Delegate) Delegate = JSB.defineClass("CardLinkDetailDockDelegate : UIViewController <UIWebViewDelegate>", {
    webViewDidFinishLoad(web:any) {
      const dock = docks.get(web)
      if (dock) { dock.loaded = true; update(dock) }
    },
    webViewShouldStartLoadWithRequestNavigationType(web:any, request:any) {
      const url = String(request.URL().absoluteString())
      if (!url.startsWith("cardlink-dock:")) return url.startsWith("about:") || url.startsWith("data:")
      const match = /^cardlink-dock:\/\/action\/(\d+)\/(\d+)(?:\/(\d+))?$/.exec(url)
      const dock = docks.get(web)
      if (dock && !web.hidden && !dock.dragging && match && Number(match[1]) === dock.revision) {
        notify(dock, { index:Number(match[2]), selected:match[3] === undefined ? undefined : Number(match[3]) })
      }
      return false
    },
    dragDetailDock(sender:any) {
      const dock = docks.get(sender.view)
      if (!dock || dock.view.hidden) return
      const area = dock.bounds, frame = dock.frame
      if (sender.state === 4 || sender.state === 5) {
        dock.dragging = false
        dock.view.frame = frame
        return
      }
      const delta = sender.translationInView(dock.host)
      const x = Math.max(area.x, Math.min(frame.x+delta.x, area.x+area.width-frame.width))
      const y = Math.max(area.y, Math.min(frame.y+delta.y, area.y+area.height-frame.height))
      dock.dragging = sender.state !== 3
      dock.view.frame = { ...frame, x, y }
      if (!dock.dragging) {
        const point = sender.locationInView(dock.host)
        notify(dock, { drop:[(point.x-area.x)/area.width,(point.y-area.y)/area.height] })
      }
    }
  }, {})
  return Delegate.new()
}

export function removeDock(dock?:Dock) {
  if (!dock) return
  docks.delete(dock.view)
  dock.view.delegate = null
  dock.view.removeFromSuperview()
}

export function syncDock(host:any, owner:string, bounds:Frame, spec:any, previous?:Dock) {
  if (!spec?.items?.length) { removeDock(previous); return }
  const { left, top, width, height, vertical, items } = spec
  if (![left,top,width,height].every(Number.isFinite) || width <= 0 || height <= 0) throw Error("操作条尺寸无效")
  const frame = { x:bounds.x+left*bounds.width, y:bounds.y+top*bounds.height,
    width:width*bounds.width, height:height*bounds.height }
  const model = JSON.stringify({vertical,items})
  let dock = previous
  if (!dock) {
    const view = new UIWebView(frame) as any
    const delegate = makeDelegate()
    dock = { host,view,delegate,owner,bounds,frame,dragging:false,loaded:false,model,revision:1 }
    docks.set(view,dock)
    try {
      view.opaque = false
      view.backgroundColor = UIColor.clearColor()
      view.scrollView.scrollEnabled = false
      view.layer.cornerRadius = 22
      view.layer.masksToBounds = true
      view.delegate = delegate
      view.addGestureRecognizer(new UIPanGestureRecognizer(delegate, "dragDetailDock:"))
      host.addSubview(view)
      view.loadHTMLStringBaseURL(dockDocument, null)
    } catch (error) { removeDock(dock); throw error }
  } else {
    dock.bounds = bounds
    dock.frame = frame
    if (!dock.dragging) dock.view.frame = frame
    if (dock.model !== model || dock.owner !== owner) {
      dock.owner = owner
      dock.model = model
      dock.revision++
      update(dock)
    }
  }
  dock.view.hidden = false
  host.bringSubviewToFront?.(dock.view)
  return dock
}
