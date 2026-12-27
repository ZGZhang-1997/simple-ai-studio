import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    // Electron 自带的模块（不把 .asar 当作文件夹的 fs）
    build: { rollupOptions: { external: ['original-fs'] } }
  },
  preload: {
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  renderer: {
    // plantuml.html：PlantUML 引擎所在的隐藏页面
    build: { rollupOptions: { input: [resolve('src/renderer/index.html'), resolve('src/renderer/plantuml.html')] } },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react()]
  }
})
