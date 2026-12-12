import { ArrowRight, BadgeCheck, ChevronRight, MapPin, Package, ShieldCheck, Sparkles, Truck } from 'lucide-react'
import { Link } from 'react-router'
import { useStorefront } from '../StorefrontContext'
import { catalogImagePlaceholder } from '../../services/catalog-media'
import CatalogStatus from '../components/CatalogStatus'
import { previewRules } from '../../features/checkout/preview'
import { usePageTitle } from '../../hooks/usePageTitle'
import { money } from '../../utils/money'
import { shopPath } from '../../utils/shopPath'
import ProductCard from '../components/ProductCard'

export default function StorefrontHome() {
  usePageTitle('Storefront')
  const { products } = useStorefront()
  return (
    <div>
      <section className="hero">
        <div className="hero-copy">
          <span className="kicker">
            <Sparkles size={14} /> Fresh from Seoul
          </span>
          <h1>
            Your bias called.
            <br />
            <em>Your shelf needs this.</em>
          </h1>
          <p>
            Official albums, fan-favorite merch, and comeback essentials—curated for PH fans and
            packed like it’s ours.
          </p>
          <div>
            <Link className="btn" to="/shop">Shop new drops <ArrowRight size={17} /></Link>
            <Link className="btn btn-secondary" to={shopPath('pre-orders')}>Browse pre-orders</Link>
          </div>
          <aside>
            <span>
              <ShieldCheck size={16} /> Authentic goods
            </span>
            <span>
              <Package size={16} /> Packed with care
            </span>
            <span>
              <Truck size={16} /> Nationwide delivery
            </span>
          </aside>
        </div>
        <div className="hero-visual">
          <img src={products[0]?.image ?? catalogImagePlaceholder} alt="Curated K-pop albums" />
          <div className="hero-card one">
            <span>COMEBACK PICK</span>
            <b>{products[0]?.connected ? products[0].name : products[0] ? 'Daydream edition' : 'K-pop merch'}</b>
          </div>
          <div className="hero-card two">
            <BadgeCheck size={18} />
            <b>Official merch</b>
            <span>Verified sourcing</span>
          </div>
        </div>
      </section>

      <section className="marquee">
        <span>DEMO · FREE SHIPPING OVER {money(previewRules.freeShippingFrom)}</span>
        <i /> <span>3 STORE PICKUP LOCATIONS</span>
        <i /> <span>SECURE PAYMENT OPTIONS</span>
      </section>

      <section className="content-section">
        <div className="section-title">
          <div>
            <span>On repeat</span>
            <h2>Fan favorites right now</h2>
          </div>
          <Link className="btn btn-ghost" to="/shop">View all <ArrowRight size={16} /></Link>
        </div>
        <CatalogStatus />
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
          <span className="kicker">Skip the shipping</span>
          <h2>
            Order online,
            <br />
            pick up near you.
          </h2>
          <p>
            Explore the three sample pickup locations from the storefront preview.
          </p>
          <Link className="btn" to="/shop">Start shopping</Link>
        </div>
        <div className="branch-list">
          {previewRules.pickupBranches.map((x) => (
            <span key={x}>
              <b><MapPin size={15} aria-hidden="true" /></b>
              <strong>{x}</strong>
              <small>Pickup in {previewRules.pickupEstimate}</small>
              <ChevronRight />
            </span>
          ))}
        </div>
      </section>
    </div>
  )
}
