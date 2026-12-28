// R3：canvas 画布脚本。解码部分由共享的 pkdrawing-core 提供——build.mjs 在构建期把
// src/pkdrawing-core-webview.ts 编译成 IIFE 并通过 __PKDRAWING_CORE_SCRIPT__ 注入；
// 本文件只保留画布专属逻辑（描线、底图叠放、错误展示）。
// PencilKit 数据格式说明与致谢：解码器遵循 libfreeform 的独立实现（MIT OR Apache-2.0）
// https://github.com/can1357/libfreeform
declare const __PKDRAWING_CORE_SCRIPT__: string

// 该 define 由 build.mjs 在构建期注入 pkdrawing-core 的 IIFE 文本；
// 测试等非 esbuild 环境没有它，此时画布脚本按缺核处理（逐 canvas 报解析失败）。
let coreScriptText = ""
try {
  coreScriptText = typeof __PKDRAWING_CORE_SCRIPT__ === "string" ? __PKDRAWING_CORE_SCRIPT__ : ""
} catch {
  coreScriptText = ""
}

export const pkDrawingStroke = String.raw`
    function stroke(s){
      // Cancel large map offsets before the canvas converts to pixel precision.
      var t=s.transform;
      c.save();c.transform(t[0],t[1],t[2],t[3],t[4]-x,t[5]-y);
      var points=s.points,width=points[0].width;
      if(points.length>1&&width>0&&points.every(function(p){return p.width===width&&p.height===width})){
        c.strokeStyle=s.color;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';
        c.beginPath();c.moveTo(points[0].x,points[0].y);
        for(var i=1;i<points.length;i++)c.lineTo(points[i].x,points[i].y);
        c.stroke()
      }else{
        c.fillStyle=s.color;c.fill(new Path2D(core.strokePath(s)))
      }
      c.restore()
    }`

// Packaged once with the same decoder as the synchronous/export renderer.
export const previewInkWorker = String.raw`
self.onmessage=function(event){
  var core=self.__mnPkdrawingCore, job=event.data;
  try{
    var ss=core.decodeStrokes(core.drawingData(job.data));
    if(!ss.length)throw Error();
    var w=1024,h=1024*job.ratio,x=0,y=0;
    if(!job.ratio){
      var b=core.strokeBounds(ss);
      x=b.minX-8;y=b.minY-8;w=Math.max(1,b.maxX+8-x);h=Math.max(1,b.maxY+8-y)
    }
    var css=job.width||Math.min(900,w);
    var density=w*h<65536?Math.max(job.density,job.fullDensity):job.density;
    var scale=Math.min(Math.max(2,css*density/w),4096/w,8192/h,Math.sqrt(4194304/(w*h)));
    var surface=new OffscreenCanvas(Math.ceil(w*scale),Math.ceil(h*scale));
    var c=surface.getContext('2d');
    c.scale(surface.width/w,surface.height/h);
    ${pkDrawingStroke}
    ss.forEach(stroke);
    var bitmap=surface.transferToImageBitmap();
    postMessage({bitmap:bitmap,css:css},[bitmap])
  }catch(e){postMessage({failed:true})}
}`

const asyncInk = String.raw`
  // One outstanding transfer. The live canvas stays intact until the new
  // bitmap is complete. Do not retain encoded drawings for zoom upgrades.
  var worker,pendingBitmap,disabled=false,queue=[],current,timeout,upgrades=new Map();
  function visible(canvas){
    return canvas.isConnected&&!canvas.closest('[hidden],details:not([open])')&&!window.frameElement?.closest('[aria-hidden="true"]')
  }
  function shutdown(){
    clearTimeout(timeout);
    pendingBitmap?.close();pendingBitmap=null;
    if(worker)worker.terminate();
    worker=null
  }
  function nextJob(){
    if(stopped||current||!queue.length)return;
    if(waitForInk(queue[0].canvas)){requestAnimationFrame(nextJob);return}
    current=queue.shift();
    var job=current;
    if(!visible(job.canvas)||disabled){
      current=null;schedule(job.canvas,job.fallback);nextJob();return
    }
    function fail(){
      if(stopped||job!==current)return;
      disabled=true;shutdown();current=null;
      if(validInk(job.canvas,job.ticket))schedule(job.canvas,job.fallback);
      nextJob()
    }
    try{
      if(!worker){
        var url=URL.createObjectURL(new Blob([window.__mnInkSource],{type:'text/javascript'}));
        try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
      }
      worker.onerror=worker.onmessageerror=fail;
      worker.onmessage=function(e){
        var bitmap=e.data.bitmap;
        if(!bitmap)return fail();
        clearTimeout(timeout);
        worker.onmessage=worker.onerror=worker.onmessageerror=null;
        pendingBitmap=bitmap;
        function commit(){
          if(stopped)return;
          if(validInk(job.canvas,job.ticket)&&waitForInk(job.canvas)){requestAnimationFrame(commit);return}
          pendingBitmap=null;
          try{
            if(!validInk(job.canvas,job.ticket))return;
            if(!visible(job.canvas)){schedule(job.canvas,function(){draw(job.canvas)});return}
            var canvas=job.canvas;
            resizeInk(canvas,function(){
              if(!job.ratio){canvas.style.width=e.data.css+'px';canvas.style.height='auto'}
              canvas.width=bitmap.width;canvas.height=bitmap.height
            });
            canvas.getContext('2d').drawImage(bitmap,0,0);
            upgrades.set(canvas,Math.max(job.density,bitmap.width/e.data.css));
            painted(canvas);
            if(density()>job.density*1.15)upgrade()
          }catch(e){fail()}
          finally{bitmap.close();if(job===current){current=null;nextJob()}}
        }
        requestAnimationFrame(commit)
      };
      timeout=setTimeout(fail,8000);
      worker.postMessage({data:job.data,ratio:job.ratio,width:job.width,density:job.density,fullDensity:devicePixelRatio*3})
    }catch(e){fail()}
  }
  function density(){return devicePixelRatio*(window.__mnCardPreview?.getScale()||1)}
  function upgrade(retry){
    if(stopped)return;
    upgrades.forEach(function(previous,canvas){
      if(!visible(canvas)||distant(canvas)||density()<=previous*1.15||canvas.width*canvas.height>=4194304)return;
      var state=tracked?.get(canvas),local=state?.local;
      if(state?.failed&&retry!==true)return;
      if(local&&localUpgrade)return;
      if(state){state.previous=previous;state.failed=false}
      if(local)localUpgrade=canvas;
      upgrades.delete(canvas);schedule(canvas,function(){draw(canvas,null,local)})
    })
  }
  function offload(canvas,encoded){
    if(disabled||queue.length>=2||!window.__mnInkSource||typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||
      encoded.length>1000000||canvas.hasAttribute('data-node-frame')||canvas.hasAttribute('data-ink-fit'))return false;
    var img=canvas.dataset.drawingOverlay==='true'&&canvas.parentElement.querySelector('img');
    queue.push({canvas:canvas,ticket:tracked?.get(canvas),data:encoded,ratio:img?img.naturalHeight/img.naturalWidth:0,
      width:img&&img.clientWidth,density:density(),fallback:function(){draw(canvas,encoded,true)}});
    nextJob();return true
  }
`

function drawingBody(workerCode: string) {
  return String.raw`
  var core = typeof __mnPkdrawingCore === 'undefined' ? null : __mnPkdrawingCore
  var progressive=typeof window!=='undefined'&&window.__mnProgressive;
  var jobs=[],disposers=[],scheduled=false,stopped=false;
  function schedule(canvas,step){
    if(stopped)return;
    if(!progressive){step();return}
    jobs.push({canvas:canvas,step:step});
    if(!scheduled){scheduled=true;requestAnimationFrame(run)}
  }
  function waitForInk(canvas){
    return window.__mnPreviewBusy?.()&&!(tracked?.has(canvas)&&window.__mnInkScrolling?.())
  }
  function run(){
    if(stopped)return;
    var moving=window.__mnPreviewBusy?.(),deferred=false;
    // Continue short decode/paint batches within this frame's shared budget.
    // Park hidden jobs separately so they cannot spin through the queue.
    var start=performance.now(),parked=[];
    while(jobs.length&&performance.now()-start<(moving?2:4)){
      var job=jobs.shift(),canvas=job.canvas;
      if(!canvas.isConnected)continue;
      if(canvas.closest('[hidden],details:not([open])')||window.frameElement?.closest('[aria-hidden="true"]')){
        parked.push(job);continue
      }
      if(moving&&waitForInk(canvas)){deferred=true;parked.push(job);continue}
      try{job.step()}catch(e){failure(canvas,e)}
    }
    scheduled=jobs.length>0||deferred;
    jobs=jobs.concat(parked);
    if(scheduled)requestAnimationFrame(run)
  }
  function esc(value){return String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
  function paint(canvas,ss,w,h,x,y,displayWidth){
    // Keep the CSS size independent from raster resolution. Allow for zoom
    // without allocating an unbounded bitmap for a long handwritten page.
    var adaptive=retained&&tracked.has(canvas)&&typeof density==='function';
    var requested=adaptive?density():devicePixelRatio*(canvas.closest('.card')?3:1);
    var scale=Math.min(Math.max(2*w,displayWidth*requested)/w,
      4096/w,8192/h,Math.sqrt(4194304/(w*h)));
    // Keep the previous complete bitmap visible during a local zoom upgrade.
    var state=adaptive&&tracked.get(canvas);
    var target=adaptive&&retained.has(canvas)?canvas.cloneNode(false):canvas;
    if(target!==canvas)state.pending=target;
    target.width=Math.ceil(w*scale);target.height=Math.ceil(h*scale);
    var c=target.getContext('2d');
    c.scale(target.width/w,target.height/h);
    var version=canvas.__mnPaint=(canvas.__mnPaint||0)+1;
    ${pkDrawingStroke}
    if(!progressive){ss.forEach(stroke);return}
    var index=0;
    function batch(){
      if(canvas.__mnPaint!==version)return;
      var start=performance.now(),end=Math.min(index+32,ss.length);
      do{stroke(ss[index++])}while(index<end&&performance.now()-start<4);
      if(index<ss.length)schedule(canvas,batch);
      else {
        if(target!==canvas){
          // Publish the fully painted node atomically. A failed allocation
          // or stroke never clears the bitmap currently being read.
          canvas.replaceWith(target);
          viewport.unobserve(canvas);tracked.delete(canvas);retained.delete(canvas);
          state.pending=null;tracked.set(target,state);viewport.observe(target);
          canvas.width=canvas.height=0;
          finishUpgrade(canvas);
          canvas=target
        }
        if(adaptive)state.local=true;
        if(adaptive)upgrades.set(canvas,Math.max(requested,canvas.width/displayWidth));
        painted(canvas);
        if(adaptive&&density()>requested*1.15)upgrade()
      }
    }
    schedule(canvas,batch)
  }
${workerCode}
  function draw(canvas,encoded,local){try{
    // Never map ink to rounded thumbnail dimensions, even on fallback.
    if(progressive&&canvas.dataset.drawingOverlay==='true'){
      var base=canvas.parentElement.querySelector('img');
      if(!base)throw Error('手写底图缺失');
      if(base.hasAttribute('data-low')||!base.complete||!base.naturalWidth){
        var retry=function(){schedule(canvas,function(){draw(canvas,encoded,local)})};
        base.addEventListener('load',retry,{once:true});
        disposers.push(function(){base.removeEventListener('load',retry)});
        return
      }
    }
    if(progressive&&!encoded&&canvas.hasAttribute('data-preview-drawing')){
      var ticket=tracked?.get(canvas);
      window.__mnReadDrawing(canvas.dataset.previewDrawing).then(function(value){
        if(!validInk(canvas,ticket))return;
        if(value)schedule(canvas,function(){draw(canvas,value,local)});
        else if(retained?.has(canvas))failure(canvas)
      }).catch(function(e){if(validInk(canvas,ticket))failure(canvas,e)});
      return
    }
    encoded=encoded||canvas.getAttribute('data-drawing');
    if(!progressive)return layout(canvas,core.decodeStrokes(core.drawingData(encoded)));
    if(!local&&typeof offload==="function"&&offload(canvas,encoded))return;
    var text=encoded.replace(/\s/g,''),bytes=new Uint8Array(Math.ceil(text.length*3/4));
    var offset=0,written=0,iterator,ss=[];
    function unpack(){
      var part=atob(text.slice(offset,offset+65536));
      for(var i=0;i<part.length;i++)bytes[written++]=part.charCodeAt(i);
      offset+=65536;
      if(offset<text.length)return schedule(canvas,unpack);
      iterator=core.strokeIterator(core.unpackDrawing(bytes.subarray(0,written)));
      schedule(canvas,decode)
    }
    function decode(){
      var start=performance.now(),left=32;
      do{
        var next=iterator.next();
        if(next.done){schedule(canvas,function(){layout(canvas,ss)});return}
        ss.push(next.value)
      }while(--left&&performance.now()-start<4);
      schedule(canvas,decode)
    }
    schedule(canvas,unpack)
  }catch(e){failure(canvas,e)}}
  function layout(canvas,ss){try{
    if(!ss.length)throw Error('笔迹为空');
    if(canvas.getAttribute('data-drawing-overlay')==='true'){
      var img=canvas.parentElement&&canvas.parentElement.querySelector('img');
      if(!img)throw Error('手写底图缺失');
      var overlay=function(){try{
        if(!img.naturalWidth||!img.naturalHeight)return;
        // NoteCardView maps an isotropic 1024-unit paper to the paint image.
        paint(canvas,ss,1024,1024*img.naturalHeight/img.naturalWidth,0,0,
          img.clientWidth||Math.min(img.naturalWidth,1024))
      }catch(e){failure(canvas,e)}};
      if(img.complete&&img.naturalWidth)overlay();else img.addEventListener('load',overlay);return
    }
    var bounds=core.strokeBounds(ss),pad=8,x=bounds.minX-pad,y=bounds.minY-pad;
    var w=Math.max(1,bounds.maxX+pad-x),h=Math.max(1,bounds.maxY+pad-y);
    var frame=canvas.getAttribute('data-node-frame');
    if(frame||canvas.getAttribute('data-ink-fit')){
      var rect=frame?frame.split(',').map(Number):[0,0,0,0],fw=rect[2],fh=rect[3];
      function intersects(left,top){
        return bounds.maxX>left&&bounds.minX<left+fw&&bounds.maxY>top&&bounds.minY<top+fh
      }
      // Stored media precedes the host's conversion to node-local drawingObj.
      // Prefer the saved origin, then test the known coordinate systems.
      var saved=canvas.getAttribute('data-ink-anchor');
      var origin=saved?saved.split(',').map(Number):null;
      if(!origin||!intersects(origin[0],origin[1])){
        origin=null;
        if(intersects(0,0))origin=[0,0];
        else if(intersects(rect[0],rect[1]))origin=rect;
        else if(intersects(10000,10000))origin=[10000,10000]
      }
      if(!origin||!(fw>0&&fh>0)){
        // No reliable anchor: keep the original stroke spacing and explicitly
        // label the estimate rather than flowing the ink below the question.
        var warning=canvas.closest('section').querySelector('[data-estimate]');
        if(warning)warning.hidden=false;
        origin=[(bounds.maxX+bounds.minX-fw)/2,(bounds.maxY+bounds.minY-fh)/2];
        if(!fw||!fh){
          origin=[x,y];rect=[0,0,w,h]
        }
      }
      var style=canvas.style;
      style.position='absolute';style.margin='0';style.maxWidth='none';
      style.background='transparent';style.pointerEvents='none';style.borderRadius='0';
      var disconnect=core.observeMapInk(canvas,ss,origin,rect,function(mapped){
        var box=core.strokeBounds(mapped),left=box.minX-pad,top=box.minY-pad;
        var width=box.maxX+pad-left,height=box.maxY+pad-top;
        style.left=left+'px';style.top=top+'px';
        style.width=width+'px';style.height=height+'px';
        paint(canvas,mapped,width,height,left,top,width)
      });
      if(progressive&&disconnect)disposers.push(disconnect);
      return
    }
    var cssW=Math.min(900,w);
    resizeInk(canvas,function(){
      canvas.style.width=cssW+'px';canvas.style.height='auto';
      paint(canvas,ss,w,h,x,y,cssW)
    });
  }catch(e){failure(canvas,e)}}
  function failure(canvas,e){
    if(retained?.has(canvas)){
      // Retry on the next interaction, never in the upgrade queue's own drain.
      var state=tracked.get(canvas);
      if(state.previous){state.failed=true;upgrades.set(canvas,state.previous)}
      releasePending(state);finishUpgrade(canvas);return
    }
    canvas.outerHTML='<div class="missing-image">手写解析失败：'+esc(e&&e.message||e)+'</div>'
  }
  var canvases=document.querySelectorAll('canvas[data-drawing]');
  // Standalone drawings can be scheduled independently. Map overlays and
  // explicitly revealed bound ink need their own geometry immediately.
  var viewport,tracked,retained,localUpgrade;
  function finishUpgrade(canvas){
    if(localUpgrade!==canvas)return;
    localUpgrade=null;
    if(!stopped&&!window.__mnPreviewBusy?.())requestAnimationFrame(upgrade)
  }
  function resizeInk(canvas,resize){
    if(tracked?.has(canvas)&&window.__mnCardPreview?.resizeInk)window.__mnCardPreview.resizeInk(canvas,resize);
    else resize()
  }
  function distant(canvas){return tracked?.get(canvas)?.near===false}
  function validInk(canvas,ticket){
    return !stopped&&canvas.isConnected&&tracked?.get(canvas)===ticket
  }
  function releasePending(state){
    if(!state.pending)return;
    state.pending.width=state.pending.height=0;
    state.pending=null
  }
  function evict(canvas,state){
    finishUpgrade(canvas);
    releasePending(state);
    // Replacing the state invalidates outstanding bridge and bitmap results.
    tracked.set(canvas,{near:state.near,started:false});
    jobs=jobs.filter(function(job){return job.canvas!==canvas});
    if(typeof queue!=='undefined'){
      queue=queue.filter(function(job){return job.canvas!==canvas});
      upgrades.delete(canvas)
    }
    if(retained.delete(canvas)||canvas.__mnPaint){
      if(canvas.width>1)canvas.style.aspectRatio=canvas.width+' / '+canvas.height;
      canvas.width=canvas.height=1
    }
  }
  function trimInk(pressure){
    if(!retained?.size)return;
    var pixels=0,limit=pressure?0:8388608;
    retained.forEach(function(size){pixels+=size});
    retained.forEach(function(size,canvas){
      if(pixels<=limit||!distant(canvas))return;
      evict(canvas,tracked.get(canvas));
      pixels-=size
    })
  }
  function painted(canvas){
    if(!retained||!tracked.has(canvas))return;
    canvas.style.aspectRatio='';
    retained.set(canvas,canvas.width*canvas.height);
    trimInk(false)
  }
  function startInk(canvas){
    schedule(canvas,function(){
      if(distant(canvas)){tracked.get(canvas).started=false;return}
      draw(canvas)
    })
  }
  function reconcile(canvas,state,pressure){
    var hidden=!state.near||frame?.getAttribute('aria-hidden')==='true'||canvas.closest('[hidden],details:not([open])');
    if(hidden){
      if(retained&&state.started&&(pressure||state.pending||localUpgrade===canvas||!retained.has(canvas)))evict(canvas,state)
    }else if(!state.started){state.started=true;startInk(canvas)}
  }
  if(progressive&&canvases.length){
    if(window.IntersectionObserver){
      tracked=new Map();
      if(window.CSS?.supports('aspect-ratio','1 / 1'))retained=new Map();
      viewport=new IntersectionObserver(function(entries){
        if(stopped)return;
        entries.forEach(function(entry){
          var canvas=entry.target,state=tracked.get(canvas);
          if(!state)return;
          state.near=entry.isIntersecting;
          reconcile(canvas,state,false);
          if(state.near&&retained?.has(canvas)){
            var size=retained.get(canvas);retained.delete(canvas);retained.set(canvas,size)
          }
        });
        trimInk(false)
      },{root:document.querySelector('[data-preview-scroll]'),rootMargin:'360px'});
      window.__mnTrimInk=function(){tracked.forEach(function(state,canvas){reconcile(canvas,state,true)})}
    }
    if(typeof upgrade==="function")window.__mnUpgradeInk=function(){upgrade(true)};
    var wake=function(){
      tracked?.forEach(function(state,canvas){reconcile(canvas,state,false)});
      if(jobs.length&&!scheduled){scheduled=true;requestAnimationFrame(run)}
    };
    var observer=new MutationObserver(wake);
    observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','open']});
    var frame=window.frameElement?.closest('.cardFrame');
    if(frame)observer.observe(frame,{attributes:true,attributeFilter:['aria-hidden']});
    window.__mnStopDrawings=function stop(){
      stopped=true;observer.disconnect();jobs=[];
      viewport?.disconnect();tracked?.forEach(releasePending);tracked?.clear();retained?.clear();delete window.__mnTrimInk;
      if(typeof shutdown==="function"){shutdown();queue=[];current=null;upgrades.clear();delete window.__mnUpgradeInk}
      disposers.splice(0).forEach(function(dispose){dispose()});
      window.removeEventListener('pagehide',stop);
      delete window.__mnStopDrawings
    };
    window.addEventListener('pagehide',window.__mnStopDrawings,{once:true})
  }
  Array.prototype.forEach.call(canvases,function(canvas){
    // Overlay reads already wait on the viewport-scheduled original image.
    if(viewport&&canvas.hasAttribute('data-preview-drawing')&&!canvas.hasAttribute('data-drawing-overlay')&&
      !canvas.closest('[data-bound-handwriting]')&&
      !canvas.hasAttribute('data-node-frame')&&!canvas.hasAttribute('data-ink-fit')){
      tracked.set(canvas,{near:false,started:false});
      viewport.observe(canvas)
    }else startInk(canvas)
  })`

}

export const pkDrawingRendererBody = drawingBody(asyncInk)

// 用拼接而不是模板插值组装：注入的 core 文本可能含模板字符串字面量
export const pkDrawingRendererScript = "(function(){" + coreScriptText + drawingBody("") + "})();"
