import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// A deploy replaces the hashed chunks, so a tab opened before it can fail to load
// one. Reload to get the new version, but not in a loop if that does not help.
const RELOAD_KEY = 'jdfit_chunk_reload'
window.addEventListener('vite:preloadError', () => {
  if (Date.now() - Number(sessionStorage.getItem(RELOAD_KEY)) < 10_000) return
  sessionStorage.setItem(RELOAD_KEY, Date.now())
  window.location.reload()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
