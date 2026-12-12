import { useStorefront } from '../StorefrontContext'

export default function CatalogStatus() {
  const { catalogStatus, catalogError, retryCatalog } = useStorefront()
  if (catalogStatus === 'ready') return null
  if (catalogStatus === 'loading') return <p role="status">Loading catalog…</p>
  return <p role="alert">{catalogError} <button className="btn btn-ghost" type="button" onClick={retryCatalog}>Retry catalog</button></p>
}
