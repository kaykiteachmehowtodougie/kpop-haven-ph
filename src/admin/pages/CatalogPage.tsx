import { useState, type FormEvent } from 'react'
import { money } from '../../utils/money'
import { categories } from '../../features/catalog/categories'
import { useAdmin } from '../context'
import { lowStockThreshold, productStock } from '../metrics'
import type { AdminProduct, Branch, StockRow } from '../model'
import Icon from '../components/Icon'
import { Confirm, DataTable, Dialog, Notice, PageHeading, Status } from '../components/Workspace'
import ProductForm from '../catalog/ProductForm'
import StockControl from '../catalog/StockControl'
import ConnectedProductForm from '../catalog/ConnectedProductForm'
import ConnectedStockControl from '../catalog/ConnectedStockControl'
import { archiveListing, cleanupCatalogImages, publishListing } from '../catalog/catalog-api'

export default function CatalogPage({ inventory = false }: { inventory?: boolean }) {
  const { role, products: demoOrActive, stock, setProducts, setInventory, availableBranches,
    connected, catalog, catalogError, refreshCatalog } = useAdmin()
  const products = connected ? catalog?.products ?? [] : demoOrActive
  const [requestedBranch, setBranch] = useState<Branch>(availableBranches[0] ?? 'Silay')
  const branch = availableBranches.includes(requestedBranch) ? requestedBranch : availableBranches[0] ?? requestedBranch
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
  const [archivedOnly, setArchivedOnly] = useState(false)
  const admin = role === 'admin'
  const options = (key: 'artist' | 'supplier') => [...new Set(products.map((product) => product[key]))].sort()
  const visible = products.filter((item) => [item.name, item.artist, item.supplier, ...item.variants.map((entry) => entry.sku ?? item.sku)].join(' ').toLowerCase().includes(query.trim().toLowerCase()) &&
    (!connected || Boolean(item.archived) === archivedOnly) && (!category || item.category === category) && (!artist || item.artist === artist) && (!supplier || item.supplier === supplier))
  const branchesTotal = stock.filter((item) => item.branch === branch).reduce((total, item) => total + item.quantity, 0)

  function save(product: AdminProduct, initial: StockRow[]) {
    setProducts((rows) => editing ? rows.map((row) => row.id === product.id ? product : row) : [...rows, product])
    if (initial.length) setInventory((rows) => [...rows, ...initial])
    setAdding(false); setEditing(undefined); setNotice('Sample product saved.')
  }

  function saved(cleanupFailed?: boolean) {
    refreshCatalog()
    setAdding(false)
    setEditing(undefined)
    setNotice(cleanupFailed ? 'Product saved. Some unused uploads still need cleanup.' : 'Product saved.')
  }

  async function cleanupImages() {
    setFailure('')
    try {
      await cleanupCatalogImages()
      setNotice('Unused image cleanup finished.')
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Could not clean up unused uploads.')
    }
  }

  async function updateListing(product: AdminProduct, reason?: string) {
    if (busy) return
    setBusy(true)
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
      setBusy(false)
    }
  }

  function archive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    if (!reason) { setFailure('Enter an archive reason.'); return }
    if (removing) void updateListing(removing, reason)
  }

  return <>
    <PageHeading title={inventory ? 'Inventory' : 'Products'} description={inventory
      ? connected ? 'Review available stock, adjustments and movement history by branch.' : 'Review and adjust local sample stock for each branch.'
      : connected ? 'Manage listings, variants, pricing and storefront visibility.' : 'Manage product listings, variants, pricing and stock in this preview.'} />
    <section className="workspace-tools"><div className="management-summary">
      <strong>{connected && !catalog ? '—' : inventory ? branchesTotal : products.filter((item) => !item.archived).length}</strong><span>{inventory ? (connected ? 'available units at ' : 'units at ') + branch + ' Branch' : 'product listings'}</span>
    </div>
      {!inventory && admin && (!connected || catalog) && <button className="primary" type="button" disabled={savingProduct} onClick={() => setAdding(!adding)}>{adding ? 'Close form' : '+ Add product'}</button>}
      {!inventory && admin && connected && catalog && !adding && <button className="row-action" type="button"
        onClick={() => void cleanupImages()}>Clean up unused images</button>}
    </section>
    <Notice text={notice} dismiss={() => setNotice('')} />
    {connected && (!catalog || catalogError) && <p role={catalogError ? 'alert' : 'status'}>{catalogError || 'Loading catalog…'}{' '}
      {catalogError && <button className="row-action" type="button" onClick={refreshCatalog}>Retry catalog</button>}</p>}
    {failure && !removing && <p className="form-error" role="alert">{failure}</p>}
    {!inventory && admin && adding && (connected
      ? <ConnectedProductForm close={() => setAdding(false)} saved={saved} onBusyChange={setSavingProduct} />
      : <ProductForm catalog={products} close={() => setAdding(false)} save={save} />)}
    <section className="product-filter-bar panel" aria-label="Product filters">
      <label className="product-search"><Icon name="search" size={16} /><input aria-label="Search products" value={query}
        placeholder="Search product, group, or supplier…" onChange={(event) => setQuery(event.target.value)} /></label>
      {inventory && <label className="branch-filter"><span>Branch inventory</span>
        <select value={branch} onChange={(event) => setBranch(event.target.value as Branch)}>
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
      {connected && <label className="catalog-check"><input type="checkbox" checked={archivedOnly}
        onChange={(event) => setArchivedOnly(event.target.checked)} /> Archived listings</label>}
      {(query || category || artist || supplier) && <button className="clear-filters" type="button"
        onClick={() => { setQuery(''); setCategory(''); setArtist(''); setSupplier('') }}>Clear filters</button>}
    </section>
    <section className="panel data-panel">
      <DataTable label={inventory ? branch + ' inventory' : 'Products'} columns={['Product', 'Category', 'Group', 'Supplier', 'Price', 'Stock', 'Status', 'Actions']}
        empty={!visible.length ? connected && !catalog ? catalogError ? 'Catalog unavailable.' : 'Loading catalog…' : 'No matching products.' : undefined}>
        {visible.map((product) => {
          const total = productStock(stock, product.id, inventory ? branch : undefined)
          const alertBranches = availableBranches.filter((location) => productStock(stock, product.id, location) <= lowStockThreshold)
          return <tr key={product.id}>
            <td><div className="product-cell">{product.image && <img src={product.image} alt="" className="product-thumb" />}
              <div><strong>{product.name}</strong><small className="branch-name">{inventory ? branch + ' Branch' : product.sku}</small></div>
            </div></td>
            <td>{product.category}</td><td>{product.artist}</td><td>{product.supplier}</td><td>{money(product.price)}</td>
            <td><strong>{total}</strong>{inventory && <small className="branch-name">Branch total</small>}</td>
            <td>{connected && !inventory && <><Status value={product.archived ? 'Archived' : product.published ? 'Published' : 'Draft'} />
              {!product.archived && !product.preorder && alertBranches.length > 0 && <small className="branch-name">Low or out · {alertBranches.join(', ')}</small>}</>}
              {(!connected || inventory) && <Status value={product.preorder && connected ? 'Display only' : total === 0 ? 'Out of stock' : total <= lowStockThreshold ? 'Low stock' : 'Active'} />}</td>
            <td>{inventory ? connected
              ? <ConnectedStockControl key={product.id + ':' + branch} product={product} branch={branch} />
              : <StockControl key={product.id + ':' + branch} product={product} branch={branch} /> : admin && !product.archived ? <div className="table-actions">
              <button className="row-action" type="button" aria-label={'Edit ' + product.name} onClick={() => setEditing(product)}>Edit</button>
              {connected && <button className="row-action" type="button" disabled={busy} onClick={() => void updateListing(product)}>
                {product.published ? 'Unpublish' : 'Publish'}</button>}
              <button className="danger-action" type="button" aria-label={(connected ? 'Archive ' : 'Remove ') + product.name}
                onClick={() => { setFailure(''); setRemoving(product) }}>{connected ? 'Archive' : 'Remove'}</button>
            </div> : <span className="read-only">Read only</span>}</td>
          </tr>
        })}
      </DataTable>
    </section>
    {admin && editing && <Dialog title={connected ? 'Edit product' : 'Edit sample product'} close={() => { if (!savingProduct) setEditing(undefined) }}>
      {connected ? <ConnectedProductForm product={editing} close={() => setEditing(undefined)} saved={saved} onBusyChange={setSavingProduct} />
        : <ProductForm product={editing} catalog={products} close={() => setEditing(undefined)} save={save} />}
    </Dialog>}
    {admin && removing && connected && <Dialog title="Archive product?" close={() => { if (!busy) setRemoving(undefined) }}>
      <p>Archive {removing.name} and remove it from the storefront. Previous orders and stock history remain available.</p>
      <form className="admin-form" onSubmit={archive}>
        <label>Archive reason<input name="reason" required disabled={busy} /></label>
        {failure && <p className="form-error" role="alert">{failure}</p>}
        <button className="row-action" type="button" disabled={busy} onClick={() => setRemoving(undefined)}>Keep product</button>
        <button className="danger-action" type="submit" disabled={busy}>{busy ? 'Archiving…' : 'Confirm archive'}</button>
      </form>
    </Dialog>}
    {admin && removing && !connected && <Confirm title="Remove sample product?" message={'Remove ' + removing.name + ' from the local catalog? Historical sample lines retain their names.'}
      close={() => setRemoving(undefined)} accept={() => {
        setProducts((rows) => rows.filter(({ id }) => id !== removing.id))
        setInventory((rows) => rows.filter(({ productId }) => productId !== removing.id))
        setRemoving(undefined); setNotice('Sample product removed.')
      }} />}
  </>
}
