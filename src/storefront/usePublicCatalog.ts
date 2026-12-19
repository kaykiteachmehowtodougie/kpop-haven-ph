import { watchCatalogChanges } from '../services/catalog-changes'
import { useEffect, useState } from 'react'
import { products as demoProducts, type Product } from '../features/catalog/products'
import { readPublicCatalog } from '../services/public-catalog'
import { appMode } from '../services/supabase'

const loadError = 'The catalog could not be loaded. Please try again.'
type Catalog = { products: Product[]; catalogStatus: 'loading' | 'ready' | 'error'; catalogStale: boolean }
const focusRefreshMs = 30_000
const refreshMs = 60_000

export function usePublicCatalog() {
  const [state, setState] = useState<Catalog>(() => ({
    products: appMode === 'demo' ? demoProducts : [],
    catalogStatus: appMode === 'demo' ? 'ready' : appMode === 'connected' ? 'loading' : 'error',
    catalogStale: false,
  }))
  const [request, setRequest] = useState(0)
  useEffect(() => {
    if (appMode !== 'connected') return
    let active: AbortController | undefined
    let queued = false
    let lastStart = 0
    function load() {
      if (active) return
      const controller = new AbortController()
      active = controller
      lastStart = Date.now()
      void readPublicCatalog(controller.signal).then(
        (products) => { if (!controller.signal.aborted) setState({ products, catalogStatus: 'ready', catalogStale: false }) },
        () => { if (!controller.signal.aborted) setState((current) => current.catalogStatus === 'ready'
          ? { ...current, catalogStale: true }
          : { products: [], catalogStatus: 'error', catalogStale: false }) },
      ).finally(() => {
        active = undefined
        if (queued && !controller.signal.aborted) {
          queued = false
          load()
        }
      })
    }
    const onFocus = () => { if (Date.now() - lastStart >= focusRefreshMs) load() }
    load()
    const stopWatching = watchCatalogChanges(() => {
      if (active) queued = true
      else load()
    })
    const interval = window.setInterval(load, refreshMs)
    window.addEventListener('focus', onFocus)
    return () => {
      stopWatching()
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
