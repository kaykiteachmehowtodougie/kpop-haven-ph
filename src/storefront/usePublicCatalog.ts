import { useEffect, useState } from 'react'
import type { Product } from '../features/catalog/products'
import { readPublicCatalog } from '../services/public-catalog'
import { appMode } from '../services/supabase'

const loadError = 'The catalog could not be loaded. Please try again.'
type Catalog = { products: Product[]; catalogStatus: 'loading' | 'ready' | 'error'; catalogStale: boolean }
const focusRefreshMs = 30_000
const refreshMs = 60_000

const cacheKey = 'kph-catalog'
// Signed image links last ten minutes, so an older copy is not reused.
function cached(): Product[] | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(cacheKey) ?? 'null') as { at: number; products: Product[] } | null
    return saved && Date.now() - saved.at < 8 * 60_000 ? saved.products : undefined
  } catch { return undefined }
}

export function usePublicCatalog() {
  const [state, setState] = useState<Catalog>(() => {
    const saved = appMode === 'connected' ? cached() : undefined
    return saved ? { products: saved, catalogStatus: 'ready', catalogStale: false }
      : { products: [], catalogStatus: appMode === 'connected' ? 'loading' : 'error', catalogStale: false }
  })
  const [request, setRequest] = useState(0)
  useEffect(() => {
    if (appMode !== 'connected') return
    let active: AbortController | undefined
    let lastStart = 0
    function load() {
      if (active) return
      const controller = new AbortController()
      active = controller
      lastStart = Date.now()
      void readPublicCatalog(controller.signal).then(
        (products) => {
          if (controller.signal.aborted) return
          try { sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), products })) } catch { /* storage full or blocked */ }
          setState({ products, catalogStatus: 'ready', catalogStale: false })
        },
        () => { if (!controller.signal.aborted) setState((current) => current.catalogStatus === 'ready'
          ? { ...current, catalogStale: true }
          : { products: [], catalogStatus: 'error', catalogStale: false }) },
      ).finally(() => { active = undefined })
    }
    const onFocus = () => { if (Date.now() - lastStart >= focusRefreshMs) load() }
    load()
    const interval = window.setInterval(load, refreshMs)
    window.addEventListener('focus', onFocus)
    return () => {
      active?.abort()
      window.clearInterval(interval)
      window.removeEventListener('focus', onFocus)
    }
  }, [request])
  return { ...state, catalogError: loadError, retryCatalog: () => {
    setState((current) => current.catalogStatus === 'ready' ? current : { ...current, catalogStatus: 'loading' })
    setRequest((value) => value + 1)
  } }
}
