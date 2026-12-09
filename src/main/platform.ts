import { app } from 'electron'

/**
 * 页面按哪个系统显示（macOS 顶部的一条、⌘ 快捷键、字体）。
 * 开发时可用环境变量 SAS_PLATFORM=darwin 在 Windows 上查看 macOS 的界面（只影响页面，不影响窗口本身）。
 */
export const UI_PLATFORM = (!app.isPackaged && process.env['SAS_PLATFORM']) || process.platform
/** 传给页面（preload 从 process.argv 读取） */
export const platformArgs = [`--sas-platform=${UI_PLATFORM}`]
export const IS_MAC = process.platform === 'darwin'
