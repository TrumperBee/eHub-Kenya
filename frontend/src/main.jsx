import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Remove the static SEO fallback shell injected at build time before React
// mounts. Non-JS crawlers read it from the raw HTML; browsers swap it for the
// live application.
document.getElementById('seo-prerender')?.remove()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
