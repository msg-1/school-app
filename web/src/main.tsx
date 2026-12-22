import './style.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Crash, watch } from './Crash'
import { applyTheme } from './theme'

applyTheme()
watch()
createRoot(document.getElementById('root')!).render(<Crash><App /></Crash>)
