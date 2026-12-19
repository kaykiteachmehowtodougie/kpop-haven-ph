import { Menu, Search, ShoppingBag, User, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { categories } from '../../features/catalog/categories'
import { shopPath } from '../../utils/shopPath'
import { useStorefront } from '../StorefrontContext'
import Button from './Button'
import { useAuth } from '../../services/auth-context'
import Logo from './Logo'
import { useCustomerPreview } from '../../features/checkout/customer-preview'

export default function StorefrontHeader() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [params] = useSearchParams()
  const query = params.get('q') ?? ''
  const menuButton = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLElement>(null)
  const { count } = useStorefront()
  const { mode, access, previousAccess } = useAuth()
  const customer = useCustomerPreview()
  const signedIn = mode === 'demo' ? customer?.verified : (access ?? previousAccess)?.role === 'customer'
  const navigate = useNavigate()

  useEffect(() => {
    if (menuOpen) menu.current?.querySelector('a')?.focus()
  }, [menuOpen])

  function selectLink() {
    if (menuOpen) menuButton.current?.focus()
    setMenuOpen(false)
  }

  return (
    <header className="header" onKeyDown={(event) => {
      if (event.key === 'Escape' && menuOpen) {
        setMenuOpen(false)
        menuButton.current?.focus()
      }
    }}>
      <div className="header-inner">
        <Logo />
        <nav id="store-navigation" ref={menu} aria-label="Shop" className={menuOpen ? 'open' : ''} onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== menuButton.current) setMenuOpen(false)
        }}>
          <Link to="/shop" onClick={selectLink}>New &amp; trending</Link>
          {categories.map(({ name, key }, index) => <Link key={key} to={shopPath(key)} className={index >= 3 ? 'mobile-nav-extra' : undefined}
            onClick={selectLink}>{name}</Link>)}
          <Link className="mobile-nav-extra" to="/track-order" onClick={selectLink}>Track order</Link>
        </nav>
        <form className="header-search" role="search" aria-label="Catalog" onSubmit={(event) => {
          event.preventDefault()
          const search = String(new FormData(event.currentTarget).get('q') ?? '').trim()
          navigate(search ? '/shop?' + new URLSearchParams({ q: search }) : '/shop')
        }}>
          <button type="submit" aria-label="Submit product search"><Search size={17} aria-hidden="true" /></button>
          <input key={query} name="q" defaultValue={query} aria-label="Search the shop" placeholder="Search your bias..." />
        </form>
        <div className="header-actions">
          <Link className="btn btn-icon" to={signedIn ? '/account' : '/login'} aria-label={signedIn ? 'My account' : 'Customer login'}><User size={17} aria-hidden="true" /></Link>
          <Link className="btn btn-icon cart-button" to="/cart" aria-label={'Shopping bag, ' + count + ' items'}>
            <ShoppingBag size={17} aria-hidden="true" />
            {count > 0 && <span>{count}</span>}
          </Link>
          <Button ref={menuButton} variant="icon" icon={menuOpen ? X : Menu} className="menu-button" aria-controls="store-navigation"
            aria-expanded={menuOpen} aria-label={menuOpen ? 'Close shop menu' : 'Open shop menu'}
            onClick={() => setMenuOpen(!menuOpen)} />
        </div>
      </div>
    </header>
  )
}
