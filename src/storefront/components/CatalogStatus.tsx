import { useStorefront } from '../StorefrontContext'
import { appMode } from '../../services/supabase'

export default function CatalogStatus() {
  const { catalogStatus, catalogStale, catalogError, retryCatalog } = useStorefront()
  if (catalogStatus === 'ready' && !catalogStale) return null
  if (catalogStatus === 'loading') return <p role="status">Loading catalog…</p>
  if (appMode === 'unavailable') return <p role="alert">The shop connection could not be verified.{' '}
    <button className="btn btn-ghost" type="button" onClick={() => window.location.reload()}>Reload storefront</button></p>
  return <p role="alert">{catalogStale ? 'Could not refresh the catalog. Product details may be out of date.' : catalogError}{' '}
    <button className="btn btn-ghost" type="button" onClick={retryCatalog}>Retry catalog</button></p>
}
