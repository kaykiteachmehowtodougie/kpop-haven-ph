import { useEffect, useState } from 'react'
import { CatalogWorkspaceError, readCatalogWorkspace, type CatalogWorkspace } from './catalog-api'

export function useCatalogWorkspace(connected: boolean, administrator: boolean) {
  const [catalog, setCatalog] = useState<CatalogWorkspace>()
  const [catalogError, setCatalogError] = useState('')
  const [request, setRequest] = useState(0)
  useEffect(() => {
    if (!connected) return
    let active: AbortController | undefined
    function load() {
      active?.abort()
      const controller = new AbortController()
      active = controller
      void readCatalogWorkspace(controller.signal, administrator).then(
        (data) => {
          if (controller.signal.aborted) return
          setCatalog(data)
          setCatalogError('')
        },
        (error: unknown) => {
          if (controller.signal.aborted) return
          if (error instanceof CatalogWorkspaceError && error.accessDenied) setCatalog(undefined)
          setCatalogError(error instanceof CatalogWorkspaceError ? error.message : 'Catalog could not be loaded.')
        },
      )
    }
    load()
    window.addEventListener('focus', load)
    const interval = window.setInterval(load, 60_000)
    return () => {
      active?.abort()
      window.removeEventListener('focus', load)
      window.clearInterval(interval)
    }
  }, [administrator, connected, request])
  return { catalog, catalogError, refreshCatalog: () => setRequest((value) => value + 1) }
}
