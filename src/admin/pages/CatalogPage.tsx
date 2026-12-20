import { readLowStockFlags } from '../catalog/low-stock-api'
import { useReport } from '../reports/report-api'
import Skeleton from '../components/Skeleton'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { money } from '../../utils/money'
import { categories } from '../../features/catalog/categories'
import { useAdmin } from '../context'
import { stockByProduct } from '../metrics'
import type { AdminProduct, Branch } from '../model'
import Icon from '../components/Icon'
import { DataTable, Dialog, Notice, PageHeading, Status } from '../components/Workspace'
import ConnectedProductForm from '../catalog/ConnectedProductForm'
import ConnectedStockControl from '../catalog/ConnectedStockControl'
import { archiveListing, cleanupCatalogImages, publishListing } from '../catalog/catalog-api'

export default function CatalogPage({ inventory = false }: { inventory?: boolean }) {
  const { role, stock, availableBranches, catalog, catalogError, refreshCatalog } = useAdmin()
  const products = catalog?.products ?? []
  const [requestedBranch, setBranch] = useState<Branch>()
  const branch = requestedBranch && availableBranches.includes(requestedBranch) ? requestedBranch : availableBranches[0]
  const stockBranch = inventory ? branch : undefined
  const balances = useMemo(() => stockByProduct(stock, stockBranch), [stock, stockBranch])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [artist, setArtist] = useState('')
  const [supplier, setSupplier] = useState('')
  const [adding, setAdding] = useState(false)
  const [savingProduct, setSavingProduct] = useState(false)
  const [editing, setEditing] = useState<AdminProduct>()
  const [removing, setRemoving] = useState<AdminProduct>()
  const [notice, setNotice] = useState('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const operation = useRef(false)
  const [archivedOnly, setArchivedOnly] = useState(false)
  const admin = role === 'admin'
  const options = (key: 'artist' | 'supplier') => [...new Set(products.map((product) => product[key]).filter(Boolean))].sort()
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const visible = products.filter((item) => {
    const search = [item.name, item.artist, item.supplier, ...item.variants.flatMap((entry) => [entry.label, entry.sku ?? item.sku])].join(' ').toLowerCase()
    return (!inventory || branch) && terms.every((term) => search.includes(term)) &&
      Boolean(item.archived) === archivedOnly && (!category || item.category === category) &&
      (!artist || item.artist === artist) && (!supplier || item.supplier === supplier)
  })
  const hasFilters = !!(query || category || artist || supplier || archivedOnly)
  const branchesTotal = stock.filter((item) => item.branch === branch).reduce((total, item) => total + item.quantity, 0)

  function saved(cleanupFailed?: boolean) {
    refreshCatalog()
    setAdding(false)
    setEditing(undefined)
    setNotice(cleanupFailed ? 'Product saved. Some unused uploads still need cleanup.' : 'Product saved.')
  }

  async function cleanupImages() {
    if (operation.current) return
    operation.current = true
    setBusy(true)
    setNotice('')
    setFailure('')
    try {
      await cleanupCatalogImages()
      setNotice('Unused image cleanup finished.')
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Could not clean up unused uploads.')
    } finally {
      operation.current = false
      setBusy(false)
    }
  }

  async function updateListing(product: AdminProduct, reason?: string) {
    if (operation.current) return
    operation.current = true
    setBusy(true)
    setNotice('')
    setFailure('')
    try {
      if (reason) await archiveListing(product.id, reason)
      else await publishListing(product.id, !product.published)
      setRemoving(undefined)
      setNotice(reason ? 'Product archived.' : product.published ? 'Product unpublished.' : 'Product published.')
      refreshCatalog()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Product action could not be completed.')
    } finally {
      operation.current = false
      setBusy(false)
    }
  }

  function archive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    if (!reason) { setFailure('Enter an archive reason.'); return }
    if (removing) void updateListing(removing, reason)
  }

  const flags = useReport(readLowStockFlags, inventory, 'low-stock-flags')
  const flaggedHere = flags.data?.filter((item) => branch && item.branch_id === catalog?.branchIds[branch]).length

  return <>
    <PageHeading title={inventory ? 'Inventory' : 'Products'} description={inventory
      ? admin ? 'Review available stock, adjustments and movement history by branch.'
        : 'Check stock at your branch and flag items that are running low.'
      : 'Manage listings, variants, pricing and storefront visibility.'} />
    <section className="workspace-tools"><div className="management-summary">
      <strong>{!catalog || inventory && !branch ? '—' : inventory ? branchesTotal : products.filter((item) => !item.archived).length}</strong>
      <span>{inventory ? branch ? `available units at ${branch} Branch` : 'branch unavailable' : 'product listings'}</span>
    </div>
      {inventory && <Link className="row-action" to={admin ? '/admin/reports/inventory' : '/admin'}>{admin ? 'Low-stock report' : 'Branch activity'}</Link>}
      {!inventory && admin && catalog && <button className="primary" type="button" disabled={savingProduct || busy}
        onClick={() => { setNotice(''); setAdding(!adding) }}>{adding ? 'Close form' : '+ Add product'}</button>}
      {!inventory && admin && catalog && !adding && <button className="row-action" type="button"
        disabled={busy} onClick={() => void cleanupImages()}>Clean up unused images</button>}
    </section>
    <Notice text={notice} dismiss={() => setNotice('')} />
    {inventory && admin && branch && !!flaggedHere && <p className="low-flag-banner" role="status">⚑ {flaggedHere} {flaggedHere === 1 ? 'item' : 'items'} flagged low by staff at {branch}.</p>}
    {!catalog && !catalogError && <Skeleton label="Loading catalog…" />}
    {catalogError && <p role="alert">{catalogError}{' '}
      {catalog && catalogError && 'Showing the last loaded catalog and balances. '}
      {catalogError && <button className="row-action" type="button" onClick={refreshCatalog}>Retry catalog</button>}</p>}
    {failure && !removing && <p className="form-error" role="alert">{failure}</p>}
    {!inventory && admin && adding && <ConnectedProductForm close={() => setAdding(false)} saved={saved} onBusyChange={setSavingProduct} />}
    <section className="product-filter-bar panel" aria-label="Product filters">
      <label className="product-search"><Icon name="search" size={16} /><input aria-label="Search products" value={query}
        placeholder="Search products, variants, SKUs or suppliers…" onChange={(event) => setQuery(event.target.value)} /></label>
      {inventory && <label className="branch-filter"><span>Branch inventory</span>
        <select value={branch ?? ''} disabled={!branch} onChange={(event) => setBranch(event.target.value as Branch)}>
          {!branch && <option value="">No available branch</option>}
          {availableBranches.map((name) => <option key={name} value={name}>{name} Branch</option>)}
        </select></label>}
      <label><span>Merch type</span><select value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="">All</option>{categories.map(({ name }) => <option key={name}>{name}</option>)}
      </select></label>
      <label><span>Group / Artist</span><select value={artist} onChange={(event) => setArtist(event.target.value)}>
        <option value="">All</option>{options('artist').map((value) => <option key={value}>{value}</option>)}
      </select></label>
      <label><span>Supplier</span><select value={supplier} onChange={(event) => setSupplier(event.target.value)}>
        <option value="">All</option>{options('supplier').map((value) => <option key={value}>{value}</option>)}
      </select></label>
      <label className="catalog-check"><input type="checkbox" checked={archivedOnly}
        onChange={(event) => setArchivedOnly(event.target.checked)} /> Archived listings</label>
      {hasFilters && <button className="clear-filters" type="button"
        onClick={() => { setQuery(''); setCategory(''); setArtist(''); setSupplier(''); setArchivedOnly(false) }}>Clear filters</button>}
    </section>
    <section className="panel data-panel">
      <DataTable label={inventory && branch ? branch + ' inventory' : inventory ? 'Inventory' : 'Products'} columns={['Product', 'Category', 'Group', 'Supplier', 'Price', 'Stock', 'Status', 'Actions']}
        empty={!visible.length ? !catalog ? catalogError ? 'Catalog unavailable.' : 'Loading catalog…'
          : inventory && !branch ? 'No available branch.' : hasFilters ? 'No matching products.' : 'No products listed.' : undefined}>
        {visible.map((product) => {
          const balance = balances.get(product.id)
          const total = balance?.total ?? 0
          const hasBalance = Boolean(balance)
          return <tr key={product.id}>
            <td><div className="product-cell">{product.image && <img src={product.image} alt="" className="product-thumb" />}
              <div><strong>{product.name}</strong><small className="branch-name">{inventory ? branch + ' Branch' : product.sku}</small></div>
            </div></td>
            <td>{product.category}</td><td>{product.artist || '—'}</td><td>{product.supplier || '—'}</td>
            <td>{!product.variants.length ? '—' : money(product.price)}</td>
            <td><strong>{!hasBalance ? '—' : total}</strong>{inventory && <small className="branch-name">Branch total</small>}</td>
            <td>{!inventory && <Status value={product.archived ? 'Archived' : product.published ? 'Published' : 'Draft'} />}
              {inventory && <Status value={product.preorder ? 'Display only' : !hasBalance ? 'No balance recorded'
                : total === 0 ? 'Out of stock' : 'In stock'} />}</td>
            <td>{inventory && branch
              ? <ConnectedStockControl key={product.id + ':' + branch} product={product} branch={branch} balances={balance?.rows} flags={flags.data} onFlagged={flags.retry} /> : admin && !product.archived ? <div className="table-actions">
              <button className="row-action" type="button" disabled={busy} aria-label={'Edit ' + product.name}
                onClick={() => { setNotice(''); setEditing(product) }}>Edit</button>
              <button className="row-action" type="button" disabled={busy} onClick={() => void updateListing(product)}>
                {product.published ? 'Unpublish' : 'Publish'}</button>
              <button className="danger-action" type="button" aria-label={'Archive ' + product.name}
                disabled={busy} onClick={() => { setNotice(''); setFailure(''); setRemoving(product) }}>Archive</button>
            </div> : <span className="read-only">Read only</span>}</td>
          </tr>
        })}
      </DataTable>
    </section>
    {admin && editing && <Dialog title="Edit product" close={() => { if (!savingProduct) setEditing(undefined) }}>
      <ConnectedProductForm product={editing} close={() => setEditing(undefined)} saved={saved} onBusyChange={setSavingProduct} />
    </Dialog>}
    {admin && removing && <Dialog title="Archive product?" close={() => { if (!busy) setRemoving(undefined) }}>
      <p>Archive {removing.name} and remove it from the storefront. Previous orders and stock history remain available.</p>
      <form className="admin-form" onSubmit={archive}>
        <label>Archive reason<input name="reason" required disabled={busy} /></label>
        {failure && <p className="form-error" role="alert">{failure}</p>}
        <button className="row-action" type="button" disabled={busy} onClick={() => setRemoving(undefined)}>Keep product</button>
        <button className="danger-action" type="submit" disabled={busy}>{busy ? 'Archiving…' : 'Confirm archive'}</button>
      </form>
    </Dialog>}
  </>
}
