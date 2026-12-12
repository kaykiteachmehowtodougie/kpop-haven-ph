import { Search, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { categories } from '../../features/catalog/categories'
import { useStorefront } from '../StorefrontContext'
import CatalogStatus from '../components/CatalogStatus'
import { usePageTitle } from '../../hooks/usePageTitle'
import Empty from '../components/Empty'
import ProductCard from '../components/ProductCard'

export default function ShopPage() {
  usePageTitle('Shop')
  const { products, catalogStatus } = useStorefront()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const category = categories.find(({ key }) => key === params.get('category'))?.name ?? 'All'
  const artist = params.get('artist') ?? 'All artists'
  const sort = params.get('sort') ?? 'Featured'
  const filtered = products.filter((product) =>
    (category === 'All' || product.category === category) &&
    (artist === 'All artists' || product.artist === artist) &&
    (product.name + ' ' + product.artist).toLowerCase().includes(query.trim().toLowerCase()),
  )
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
        <p>Official releases, concert essentials, and little joys for every kind of fan.</p>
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
            <select className="mobile-category" aria-label="Category" value={params.get('category') ?? ''} onChange={(event) => filter('category', event.target.value)}>
              <option value="">All categories</option>
              {categories.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
            </select>
            {['All', ...categories.map(({ name }) => name)].map((x) => (
              <button
                className={category === x ? 'active' : ''}
                key={x}
                aria-pressed={category === x}
                onClick={() => filter('category', categories.find(({ name }) => name === x)?.key ?? '')}
              >
                {x}
                <span>
                  {x === 'All' ? products.length : products.filter((p) => p.category === x).length}
                </span>
              </button>
            ))}
          </div>
          <div>
            <b>Artist</b>
            <select aria-label="Artist" value={artist} onChange={(e) => filter('artist', e.target.value)}>
              <option>All artists</option>
              {[...new Set(products.map((p) => p.artist))].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div className="filter-note">
            <ShieldCheck size={18} />
            <span>
              <b>Authenticity promise</b>
              <small>All official items come from verified distributors.</small>
            </span>
          </div>
        </aside>
        <div className="listing">
          <div className="listing-tools">
            <span>{filtered.length} items</span>
            <label>
              <SlidersHorizontal size={15} />
              <select aria-label="Sort products" value={sort} onChange={(e) => filter('sort', e.target.value)}>
                <option>Featured</option>
                <option>Price: low to high</option>
                <option>Price: high to low</option>
              </select>
            </label>
          </div>
          {catalogStatus !== 'ready' ? <CatalogStatus /> : filtered.length ? (
            <div className="product-grid shop-grid">
              {filtered.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          ) : (
            <Empty
              icon={Search}
              title="No matches found"
              text="Try another artist, category, or search term."
              action="Clear filters"
              onAction={() => setParams({})}
            />
          )}
        </div>
      </div>
    </div>
  )
}
