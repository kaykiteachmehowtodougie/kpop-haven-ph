import { useEffect, useState } from 'react'
import { products as demoProducts, type Product } from '../features/catalog/products'
import { readPublicCatalog } from '../services/public-catalog'
import { appMode } from '../services/supabase'

const loadError = 'The catalog could not be loaded. Please try again.'
type Catalog = { products: Product[]; catalogStatus: 'loading' | 'ready' | 'error' }

export function usePublicCatalog() {
  const [state, setState] = useState<Catalog>(() => ({
    products: appMode === 'demo' ? demoProducts : [],
    catalogStatus: appMode === 'demo' ? 'ready' : appMode === 'connected' ? 'loading' : 'error',
  }))
  const [request, setRequest] = useState(0)
  useEffect(() => {
    if (appMode !== 'connected') return
    let active: AbortController | undefined
    function load() {
      active?.abort()
      const controller = new AbortController()
      active = controller
      void readPublicCatalog(controller.signal).then(
        (products) => { if (!controller.signal.aborted) setState({ products, catalogStatus: 'ready' }) },
        () => { if (!controller.signal.aborted) setState({ products: [], catalogStatus: 'error' }) },
      )
    }
    load()
    const interval = window.setInterval(load, 60_000)
    window.addEventListener('focus', load)
    return () => {
      active?.abort()
      window.clearInterval(interval)
      window.removeEventListener('focus', load)
    }
  }, [request])
  return { ...state, catalogError: loadError, retryCatalog: () => {
    setState({ products: [], catalogStatus: 'loading' })
    setRequest((value) => value + 1)
  } }
}
