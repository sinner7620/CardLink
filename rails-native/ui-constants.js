// P1-7：原生-共享 UI 常量单一来源。
// JSB.require 共享全局作用域：本模块挂载的 __MNAM_UI_CONSTANTS__ 可被
// WebPanelController / rails-core（AnswerMatcherCore）读取。
// web 侧经桥接命令 uiConstants 获取，写入 CSS 变量 --mn-topbar-touch-height（触摸布局顶栏/拖拽热区）。
var __MNAM_UI_CONSTANTS__ = {
  /** 顶栏拖拽热区与触摸布局（iPad）顶栏高度：桌面紧凑顶栏 36px 由 web 样式提供，热区不随之缩小 */
  TITLE_HEIGHT: 42,
  /** 顶栏右侧（或左侧）108pt 关闭/重置/刷新胶囊及 12pt 安全留白 */
  CONTROL_CLUSTER_WIDTH: 120,
  /** 面板最小尺寸 */
  MIN_WIDTH: 460,
  MIN_HEIGHT: 360
};
