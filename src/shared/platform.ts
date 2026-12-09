/** macOS：主窗口顶部放红黄绿按钮和菜单的一条的高度（px，不随字号缩放：系统按钮大小固定） */
export const MAC_BAR_H = 30
/** macOS：红黄绿按钮的位置（左上角），在这一条中上下居中 */
export const MAC_TRAFFIC_LIGHTS = { x: 13, y: 8 }
/** macOS：顶部这一条中菜单的操作，由主进程执行 */
export type MacMenuAction =
  | 'about'
  | 'hide'
  | 'hideOthers'
  | 'quit'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'selectAll'
  | 'minimize'
  | 'zoom'
  | 'fullscreen'
/** 主进程菜单发给页面的命令 */
export type AppMenuCommand = 'settings'
