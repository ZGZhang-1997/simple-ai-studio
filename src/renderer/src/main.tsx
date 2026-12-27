import { createRoot } from 'react-dom/client'
import 'katex/dist/katex.min.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/markdown.css'
import App from './App'
import AuxWindowApp from './AuxWindowApp'
import { AUX_WINDOW, init } from './store/appStore'
import { IS_MAC } from './lib/platform'
import { trackScreenPixel } from './lib/screenPixel'
import { MAC_LIGHTS_W } from '@shared/platform'

trackScreenPixel()
if (IS_MAC) {
  document.documentElement.classList.add('mac')
  document.documentElement.style.setProperty('--mac-lights-w', `${MAC_LIGHTS_W}px`)
}

// 小窗（独立的辅助窗口）只显示主窗口推送的内容，不读取和保存数据
if (!AUX_WINDOW) void init()
createRoot(document.getElementById('root')!).render(AUX_WINDOW ? <AuxWindowApp /> : <App />)
