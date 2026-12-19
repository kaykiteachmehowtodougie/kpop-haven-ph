import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import App from './App'
import { AuthProvider } from './services/AuthProvider'
import { initializeBackend, appMode, configuredEnvironment, internalDemoBuild } from './services/supabase'
import './styles/base.css'
import './presentation/banner.css'

const staticNotice = document.querySelector('body > .presentation-notice')
const root = createRoot(document.getElementById('root')!)
root.render(<p className="content-section" role="status">Loading K-POP HAVEN PH…</p>)
void initializeBackend().then(() => root.render(
  <StrictMode>
    {!staticNotice && <aside className="presentation-notice" aria-label="Environment">
      {appMode === 'demo' ? <><strong>Demo Mode</strong><span>Fictional data &middot; Simulated transactions</span></>
        : appMode !== 'connected' ? 'Connection unavailable'
        : internalDemoBuild ? 'Internal demo - Read only'
        : configuredEnvironment === 'production' ? 'Production'
        : configuredEnvironment === 'staging' ? 'Staging' : 'Development'}
    </aside>}
    <BrowserRouter>
      <AuthProvider><App /></AuthProvider>
    </BrowserRouter>
  </StrictMode>,
))
