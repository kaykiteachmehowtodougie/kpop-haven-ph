import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App'
import { AuthProvider } from './services/AuthProvider'
import { initializeBackend } from './services/supabase'
import './styles/base.css'

const root = createRoot(document.getElementById('root')!)
root.render(<p className="content-section" role="status">Loading K-POP HAVEN PH…</p>)
void initializeBackend().then(() => root.render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider><App /></AuthProvider>
    </BrowserRouter>
  </StrictMode>,
))
