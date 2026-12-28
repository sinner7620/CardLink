import React, { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { sceneWindowSize, importScenePresets, readSceneSizePresets, removeSceneSizePreset, saveSceneSizePreset, setSceneWindowSize, readDefaultSceneSize, saveDefaultSceneSize, resetSceneWindowSize } from "./lib/sceneWindow"
import { SceneSizePanel } from "./SceneSizePanel"
import "./scene-window.css"

export function SceneWindowControls({ side = "left", resizePanel }) {
  const [expanded, setExpanded] = useState(false), [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const [defaultSize, setDefaultSize] = useState(() => readDefaultSceneSize());
  const [presets, setPresets] = useState(() => readSceneSizePresets());
  const drag = useRef(null), pending = useRef(null), timer = useRef(null), moved = useRef(false);
  useEffect(() => {
    function update() { setSize({ width: window.innerWidth, height: window.innerHeight }); }
    const show = () => { update(); setExpanded(value => !value) }
    const migrate = event => {
      try {
        importScenePresets(event.detail)
        setPresets(readSceneSizePresets())
        setDefaultSize(readDefaultSceneSize())
      } catch { /* Retain local presets if the previous storage is unavailable. */ }
    }
    window.addEventListener("cardlink:legacy-sizes", migrate)
    window.addEventListener("cardlink:window-size", show)
    window.addEventListener("resize", update);
    const keydown = event => { if (event.key === "Escape") setExpanded(false); };
    const collapsed = () => setExpanded(false);
    window.addEventListener("keydown", keydown);
    window.addEventListener("mn:workbenchCollapse", collapsed);
    return () => {
      window.removeEventListener("cardlink:legacy-sizes", migrate)
      window.removeEventListener("cardlink:window-size", show)
      window.removeEventListener("resize", update); clearTimeout(timer.current);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("mn:workbenchCollapse", collapsed);
    };
  }, []);
  function resize(width, height) {
    if (!resizePanel) return setSize(setSceneWindowSize(width, height))
    resizePanel(sceneWindowSize(width, height)).then(result => {
      if (result?.frame) setSize({ width: result.frame.width, height: result.frame.height })
    })
  }
  const save = useCallback(() => setPresets(saveSceneSizePreset(window.innerWidth, window.innerHeight)), []);
  const remove = useCallback(preset => { setPresets(removeSceneSizePreset(preset.width, preset.height)); setDefaultSize(readDefaultSceneSize()); }, []);
  const selectDefault = useCallback(preset => setDefaultSize(saveDefaultSceneSize(preset.width, preset.height)), []);
  const reset = () => resizePanel ? resize(defaultSize.width, defaultSize.height) : setSize(resetSceneWindowSize());
  const close = useCallback(() => setExpanded(false), []);
  function flush() {
    clearTimeout(timer.current); timer.current = null;
    if (pending.current) { resize(pending.current.width, pending.current.height); pending.current = null; }
  }
  function finish(cancelled = false) {
    if (cancelled) { clearTimeout(timer.current); timer.current = null; pending.current = null; }
    else flush();
    drag.current = null;
  }
  const resizeHandlers = {
    onPointerDown: event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); moved.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.screenX, y: event.screenY, width: window.innerWidth, height: window.innerHeight };
        }, onPointerMove: event => {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    if (Math.abs(event.screenX - start.x) + Math.abs(event.screenY - start.y) > 4) moved.current = true;
    pending.current = { width: start.width + event.screenX - start.x, height: start.height + event.screenY - start.y };
    if (!timer.current) timer.current = setTimeout(flush, 70);
        }, onPointerUp: event => {
    if (drag.current?.id !== event.pointerId) return;
    finish();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        }, onPointerCancel: () => finish(true), onLostPointerCapture: () => finish(true), onKeyDown: event => {
    const step = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[event.key];
    if (step) { event.preventDefault(); resize(window.innerWidth + step[0], window.innerHeight + step[1]); }
        }
  };
  if (typeof document === "undefined") return null;
  return <>
    {expanded && createPortal(<div className="sceneSizePopover" data-side={side} role="dialog" aria-label="窗口大小">
      <SceneSizePanel size={size} presets={presets} defaultSize={defaultSize} onDefault={selectDefault} onReset={reset} onResize={resize} onSave={save} onRemove={remove} onClose={close} />
    </div>, document.body)}
    {createPortal(resizePanel ? (
      // 经典面板的 14pt 圆角与弧线同心。上层原生热区负责交互。
      <svg className="sceneResizeGrip" viewBox="0 0 44 44" aria-hidden="true">
        <path d="M32 42.5 A10.5 10.5 0 0 0 42.5 32" strokeWidth="2.5" />
      </svg>
    ) : (
      <button type="button" className="sceneResizeGrip" aria-label="右下角拖动缩放窗口" title="拖动缩放；点击设置尺寸；方向键微调" aria-expanded={expanded}
        {...resizeHandlers} onClick={() => { if (!moved.current) setExpanded(value => !value); }}>
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <path d="M19.5 39.5 A24 24 0 0 0 39.5 19.5" strokeWidth="3.5" />
        </svg>
      </button>
    ), document.body)}
  </>;
}
