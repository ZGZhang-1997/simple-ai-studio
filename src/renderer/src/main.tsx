import { createRoot } from 'react-dom/client'
import 'katex/dist/katex.min.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/markdown.css'
import App from './App'
import AuxWindowApp from './AuxWindowApp'
import { AUX_WINDOW, init } from './store/appStore'

// 小窗（独立的辅助窗口）只显示主窗口推送的内容，不读取和保存数据
if (!AUX_WINDOW) void init()
createRoot(document.getElementById('root')!).render(AUX_WINDOW ? <AuxWindowApp /> : <App />)
