import { createRoot } from 'react-dom/client'
import 'katex/dist/katex.min.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/markdown.css'
import App from './App'
import { init } from './store/appStore'

void init()
createRoot(document.getElementById('root')!).render(<App />)
