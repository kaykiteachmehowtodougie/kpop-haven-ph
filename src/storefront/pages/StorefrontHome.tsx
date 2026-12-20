import { ArrowRight, BadgeCheck, MapPin, Package, ShieldCheck, Sparkles, Truck } from 'lucide-react'
import { Link } from 'react-router'
import { useStorefront } from '../StorefrontContext'
import { catalogImagePlaceholder } from '../../services/catalog-media'
import CatalogStatus from '../components/CatalogStatus'
import { usePageTitle } from '../../hooks/usePageTitle'
import { shopPath } from '../../utils/shopPath'
import ProductCard from '../components/ProductCard'

export default function StorefrontHome() {
  usePageTitle('Storefront')
  const { products, catalogStatus } = useStorefront()
  const heroImage = products[0]?.image ?? catalogImagePlaceholder
  return (
    <div>
      <section className="hero">
        <div className="hero-copy">
          <span className="kicker">
            <Sparkles size={14} /> For PH fans
          </span>
          <h1>
            Your bias called.
            <br />
            <em>Your shelf needs this.</em>
          </h1>
          <p>
            K-pop albums, fan-favorite merch, and comeback essentials—curated for PH fans and
            packed like it’s ours.
          </p>
          <div>
            <Link className="btn" to="/shop">Shop new drops <ArrowRight size={17} /></Link>
            <Link className="btn btn-secondary" to={shopPath('pre-orders')}>Browse pre-orders</Link>
          </div>
          <aside>
            <span>
              <ShieldCheck size={16} /> Product details and variants
            </span>
            <span>
              <Package size={16} /> Packed with care
            </span>
            <span>
              <Truck size={16} /> Shipping &amp; pickup information
            </span>
          </aside>
        </div>
        <div className="hero-visual">
          <img src={heroImage} alt={heroImage === catalogImagePlaceholder ? '' : products[0]?.gallery?.[0]?.alt || products[0]?.name || ''} />
          <div className="hero-card one">
            <span>COMEBACK PICK</span>
            <b>{products[0]?.name ?? 'K-pop merch'}</b>
          </div>
          <div className="hero-card two">
            <BadgeCheck size={18} />
            <b>K-pop merch</b>
            <span>Explore the catalog</span>
          </div>
        </div>
      </section>

      <section className="marquee">
        <span>ALBUMS &amp; LIGHTSTICKS</span>
        <i /> <span>COLLECTIBLES &amp; APPAREL</span>
        <i /> <span>PRE-ORDER CATALOG</span>
      </section>

      <section className="content-section">
        <div className="section-title">
          <div>
            <span>On repeat</span>
            <h2>From the catalog</h2>
          </div>
          <Link className="btn btn-ghost" to="/shop">View all <ArrowRight size={16} /></Link>
        </div>
        <CatalogStatus />
        {catalogStatus === 'ready' && !products.length && <p>No products are listed yet.</p>}
        <div className="product-grid">
          {products.slice(0, 4).map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>

      <section className="category-section content-section">
        <div className="section-title">
          <div>
            <span>Find your era</span>
            <h2>Shop by mood</h2>
          </div>
          <Link className="btn btn-ghost" to="/shop">All categories <ArrowRight size={16} /></Link>
        </div>
        <div className="category-grid">
          <Link to={shopPath('albums')} className="cat cat-albums">
            <h3>Albums</h3>
            <p>Build the shelf of your dreams.</p>
            <ArrowRight />
          </Link>
          <Link to={shopPath('lightsticks')} className="cat cat-glow">
            <h3>Lightsticks</h3>
            <p>Ready for concert night.</p>
            <ArrowRight />
          </Link>
          <Link to={shopPath('collectibles')} className="cat cat-cards">
            <h3>Photocards</h3>
            <p>Collect your favorite pulls.</p>
            <ArrowRight />
          </Link>
        </div>
      </section>

      <section className="store-banner content-section">
        <div>
          <span className="kicker">Store pickup</span>
          <h2>
            Planning to
            <br />
            pick up an order?
          </h2>
          <p>Pickup locations and hours are unavailable.</p>
          <Link className="btn" to="/shop">Start shopping</Link>
        </div>
        <div className="branch-list">
          <span>
            <b><MapPin size={15} aria-hidden="true" /></b>
            <strong><Link to="/help">Shipping &amp; pickup help</Link></strong>
          </span>
        </div>
      </section>
    </div>
  )
}
