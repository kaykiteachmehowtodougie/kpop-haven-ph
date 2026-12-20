import { useEffect, useState } from 'react'
import { pageCache } from '../../services/page-cache'
import { CatalogWorkspaceError, readCatalogWorkspace, type CatalogWorkspace } from './catalog-api'

const focusRefreshMs = 30_000
// The whole catalog is large, so a background tab does not poll and a visible one polls rarely.
const pollMs = 5 * 60_000

export function useCatalogWorkspace(connected: boolean, administrator: boolean) {
  const [catalog, setCatalog] = useState<CatalogWorkspace | undefined>(() => connected
    ? pageCache.get('catalog:' + administrator) as CatalogWorkspace | undefined : undefined)
  const [catalogError, setCatalogError] = useState('')
  const [request, setRequest] = useState(0)
  useEffect(() => {
    if (!connected) return
    let active: AbortController | undefined
    let lastStart = 0
    function load() {
      if (active) return
      const controller = new AbortController()
      active = controller
      lastStart = Date.now()
      void readCatalogWorkspace(controller.signal, administrator).then(
        (data) => {
          if (controller.signal.aborted) return
          pageCache.set('catalog:' + administrator, data)
          setCatalog(data)
          setCatalogError('')
        },
        (error: unknown) => {
          if (controller.signal.aborted) return
          if (error instanceof CatalogWorkspaceError && error.accessDenied) {
            pageCache.delete('catalog:' + administrator)
            setCatalog(undefined)
          }
          setCatalogError(error instanceof CatalogWorkspaceError ? error.message : 'Catalog could not be loaded.')
        },
      ).finally(() => { active = undefined })
    }
    const onFocus = () => { if (Date.now() - lastStart >= focusRefreshMs) load() }
    load()
    window.addEventListener('focus', onFocus)
    const interval = window.setInterval(() => { if (!document.hidden) load() }, pollMs)
    return () => {
      active?.abort()
      window.removeEventListener('focus', onFocus)
      window.clearInterval(interval)
    }
  }, [administrator, connected, request])
  return { catalog, catalogError, refreshCatalog: () => setRequest((value) => value + 1) }
}
