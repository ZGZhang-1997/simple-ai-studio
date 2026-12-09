/** 页面按 macOS 显示：顶部放红黄绿按钮和菜单的一条、⌘ 快捷键、系统字体 */
export const IS_MAC = window.api.platform === 'darwin'
/** 快捷键中的修饰键名称：macOS 为 ⌘，其他为 Ctrl */
export const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl'
/** 是否按下了修饰键（macOS 为 Command，其他为 Ctrl） */
export const isModKey = (e: { ctrlKey: boolean; metaKey: boolean }): boolean => (IS_MAC ? e.metaKey : e.ctrlKey)
