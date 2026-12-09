import { TAB_BAR_REM } from './defaults'

/** macOS：红黄绿按钮（系统绘制）距窗口左边的距离（px） */
const MAC_LIGHTS_X = 13
/** macOS：红黄绿按钮的高度（px），用于在第一行中上下居中 */
const MAC_LIGHTS_H = 14
/** macOS：第一行中为红黄绿按钮让出的宽度（从窗口左边算起，px；按钮大小固定，不随字号缩放） */
export const MAC_LIGHTS_W = 76

/** macOS：红黄绿按钮的位置：在窗口左上角，于标签栏所在的第一行（不含底边线）中上下居中 */
export function macLightsPosition(fontSize: number): { x: number; y: number } {
  const row = Math.round(TAB_BAR_REM * fontSize) - 1
  return { x: MAC_LIGHTS_X, y: Math.round((row - MAC_LIGHTS_H) / 2) }
}

/** 主进程菜单发给页面的命令 */
export type AppMenuCommand = 'settings'
