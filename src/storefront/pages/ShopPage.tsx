import { Search, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { categories } from '../../features/catalog/categories'
import { useStorefront } from '../StorefrontContext'
import CatalogStatus from '../components/CatalogStatus'
import { usePageTitle } from '../../hooks/usePageTitle'
import Empty from '../components/Empty'
import ProductCard from '../components/ProductCard'
import { appMode } from '../../services/supabase'

const sortOptions = ['Featured', 'Price: low to high', 'Price: high to low']

export default function ShopPage() {
  usePageTitle('Shop')
  const { products, catalogStatus } = useStorefront()
  const demo = appMode === 'demo'
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const category = categories.find(({ key }) => key === params.get('category'))
  const artist = params.get('artist') ?? ''
  const artists = [...new Set(products.map((product) => product.artist).filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const sort = sortOptions.find((option) => option === params.get('sort')) ?? sortOptions[0]
  const hasFilters = Boolean(query.trim() || category || artist || sort !== sortOptions[0])
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const matching = products.filter((product) => {
    const searchable = [product.name, product.artist, product.sku, ...product.variants.map((variant) => variant.sku)].join(' ').toLowerCase()
    return (!artist || product.artist === artist) && words.every((word) => searchable.includes(word))
  })
  const filtered = matching.filter((product) => !category || product.category === category.name)
  if (sort === 'Price: low to high') filtered.sort((a, b) => a.price - b.price)
  if (sort === 'Price: high to low') filtered.sort((a, b) => b.price - a.price)

  function filter(key: string, value: string, replace = false) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace, preventScrollReset: true })
  }

  return (
    <div className="shop-page content-section">
      <div className="shop-heading">
        <span className="kicker">The collection</span>
        <h1>Find your next favorite</h1>
        <p>{demo ? 'Official releases' : 'K-pop releases'}, concert essentials, and little joys for every kind of fan.</p>
        {demo && category?.key === 'pre-orders' && <Link to="/preorders">Browse fictional pre-order campaigns</Link>}
      </div>
      <div className="mobile-search">
        <Search size={17} />
        <input
          value={query}
          onChange={(e) => filter('q', e.target.value, true)}
          aria-label="Search products"
          placeholder="Search products"
        />
      </div>
      <div className="shop-layout">
        <aside className="filters">
          <div>
            <b>Category</b>
            <select className="mobile-category" aria-label="Category" value={category?.key ?? ''} onChange={(event) => filter('category', event.target.value)}>
              <option value="">All categories</option>
              {categories.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
            </select>
            {[{ name: 'All', key: '' }, ...categories].map(({ name, key }) => (
              <button
                type="button" className={(category?.key ?? '') === key ? 'active' : ''}
                key={key}
                aria-pressed={(category?.key ?? '') === key}
                onClick={() => filter('category', key)}
              >
                {name}
                <span>
                  {key ? matching.filter((p) => p.category === name).length : matching.length}
                </span>
              </button>
            ))}
          </div>
          <div>
            <b>Artist</b>
            <select aria-label="Artist" value={artist} onChange={(e) => filter('artist', e.target.value)}>
              <option value="">All artists</option>
              {artist && !artists.includes(artist) && <option>{artist}</option>}
              {artists.map((name) => <option key={name}>{name}</option>)}
            </select>
          </div>
          <div className="filter-note">
            <ShieldCheck size={18} />
            {demo ? <span>
              <b>Authenticity promise</b>
              <small>All official items come from verified distributors.</small>
            </span> : <span>
              <b>Order help</b>
              <small><Link to="/help">Shipping, pickup and returns</Link></small>
            </span>}
          </div>
        </aside>
        <div className="listing">
          <div className="listing-tools">
            <span role="status">{catalogStatus === 'ready' && `${filtered.length} ${filtered.length === 1 ? 'item' : 'items'}`}</span>
            {hasFilters && filtered.length > 0 && <button className="btn btn-ghost" type="button" onClick={() => setParams({}, { preventScrollReset: true })}>Clear filters</button>}
            <label>
              <SlidersHorizontal size={15} />
              <select aria-label="Sort products" value={sort} onChange={(e) => filter('sort', e.target.value)}>
                {sortOptions.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
          </div>
          <CatalogStatus />
          {catalogStatus === 'ready' && (filtered.length ? (
            <div className="product-grid shop-grid">
              {filtered.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          ) : (
            <Empty
              icon={Search}
              title={hasFilters ? 'No matches found' : 'No products listed yet'}
              text={hasFilters ? 'Try another search, SKU, artist, or category.' : 'Check back for catalog updates.'}
              action={hasFilters ? 'Clear filters' : undefined}
              onAction={hasFilters ? () => setParams({}, { preventScrollReset: true }) : undefined}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
