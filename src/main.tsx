import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App'
import { AuthProvider } from './services/AuthProvider'
import { initializeBackend } from './services/supabase'
import './styles/base.css'

const root = createRoot(document.getElementById('root')!)
const backend = import.meta.env.VITE_SUPABASE_URL
if (backend) document.head.append(Object.assign(document.createElement('link'), { rel: 'preconnect', href: backend, crossOrigin: 'anonymous' }))
root.render(<p className="content-section spinner-text" role="status">Loading K-POP HAVEN PH…</p>)
void initializeBackend().then(() => root.render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider><App /></AuthProvider>
    </BrowserRouter>
  </StrictMode>,
))
