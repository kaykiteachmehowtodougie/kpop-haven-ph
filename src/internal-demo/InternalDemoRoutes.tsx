import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, Outlet, Route, Routes, useParams } from 'react-router'
import { DataTable } from '../admin/components/Workspace'
import type { Product } from '../features/catalog/products'
import { signInWithPassword } from '../services/auth-actions'
import { useAuth } from '../services/auth-context'
import { catalogImagePlaceholder } from '../services/catalog-media'
import { readPublicCatalog } from '../services/public-catalog'
import { supabase } from '../services/supabase'
import type { Database } from '../services/database.types'
import Logo from '../storefront/components/Logo'
import AuthCallbackPage from '../storefront/pages/AuthCallbackPage'
import '../styles/admin.css'
import '../styles/storefront.css'

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })
type DemoOrder = Database['public']['Functions']['read_internal_demo_orders']['Returns'][number]

function DemoLayout() {
  const auth = useAuth()
  return <div className="storefront">
    <header className="content-section">
      <Logo />
      <nav aria-label="Demonstration">
        <Link to="/shop">Shop</Link>{' · '}
        <Link to="/account/orders">My orders</Link>{' · '}
        <Link to="/admin">Admin dashboard</Link>{' · '}
        {auth.session ? <button type="button" onClick={() => void auth.signOut()}>Sign out</button> : <Link to="/login">Sign in</Link>}
      </nav>
      <p>Internal demonstration · Read-only</p>
    </header>
    <main><Outlet /></main>
  </div>
}

function DemoLogin({ workspace = false }: { workspace?: boolean }) {
  const auth = useAuth()
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  if (auth.status === 'ready' && auth.access?.role === (workspace ? 'admin' : 'customer')) {
    return <Navigate to={workspace ? '/admin' : '/account/orders'} replace />
  }
  if (auth.session) return <p className="content-section" role="alert">Sign out to switch to an approved demo account.</p>
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    form.reset()
    setBusy(true)
    setFeedback(await signInWithPassword(String(fields.get('email') ?? '').trim(), String(fields.get('password') ?? '')))
    setBusy(false)
  }
  return <form className="auth-form" onSubmit={submit}>
    <h1>{workspace ? 'Administrator sign-in' : 'Customer sign-in'}</h1>
    <label>Email <input name="email" type="email" autoComplete="email" required /></label>
    <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
    <button className="btn btn-primary" disabled={busy || auth.status !== 'signed-out'}>Sign in</button>
    {feedback && <p role="alert">{feedback}</p>}
  </form>
}

function DemoCatalog({ detail = false }: { detail?: boolean }) {
  const { productId } = useParams()
  const auth = useAuth()
  const user = auth.session?.user.id
  const [result, setResult] = useState<{ user?: string; products: Product[]; failed?: boolean }>()
  useEffect(() => {
    const controller = new AbortController()
    void readPublicCatalog(controller.signal).then((products) => {
      if (!controller.signal.aborted) setResult({ user, products })
    }, () => {
      if (!controller.signal.aborted) setResult({ user, products: [], failed: true })
    })
    return () => controller.abort()
  }, [user])
  const current = result && result.user === user ? result : undefined
  const products = current?.products.filter((item) => !detail || item.slug === productId) ?? []
  return <section className="content-section">
    <h1>{detail ? 'Product details' : 'Shop K-POP HAVEN PH'}</h1>
    {!current ? <p role="status">Loading approved fixtures…</p> : current.failed ? <p role="alert">Demo catalog unavailable.</p>
      : !products.length ? <p>No approved products found.</p> : <div className="product-grid shop-grid">
        {products.map((product) => <article className="product-card" key={product.id}>
          <Link to={`/products/${product.slug}`}><span className="product-image"><img src={catalogImagePlaceholder} alt="" /></span><h2>{product.name}</h2></Link>
          <p>{product.artist} · {peso.format(product.price)}</p>
          {detail && <><p>{product.description}</p><ul>{product.variants?.map((item) => <li key={item.id}>{item.label} · {peso.format(item.price ?? product.price)}</li>)}</ul></>}
        </article>)}
      </div>}
  </section>
}

function DemoOrders({ workspace = false }: { workspace?: boolean }) {
  const auth = useAuth()
  const permitted = auth.status === 'ready' && auth.access?.role === (workspace ? 'admin' : 'customer')
  const user = permitted ? auth.session?.user.id : undefined
  const [result, setResult] = useState<{ user: string; orders: DemoOrder[]; failed?: boolean }>()
  useEffect(() => {
    if (!user || !supabase) return
    const controller = new AbortController()
    void supabase.rpc('read_internal_demo_orders', { p_workspace: workspace }).abortSignal(controller.signal).then(({ data, error }) => {
      if (!controller.signal.aborted) setResult({ user, orders: data ?? [], failed: Boolean(error) })
    })
    return () => controller.abort()
  }, [user, workspace])
  if (auth.status === 'signed-out') return <Navigate to={workspace ? '/admin/login' : '/login'} replace />
  if (auth.status === 'loading') return <p className="content-section" role="status">Checking demo access…</p>
  if (!user) return <p className="content-section" role="alert">This account cannot view demo orders.</p>
  const current = result?.user === user ? result : undefined
  return <section className="content-section admin">
    <h1>{workspace ? 'Admin dashboard' : 'My orders'}</h1>
    {!current ? <p role="status">Loading approved orders…</p> : current.failed ? <p role="alert">Demo orders unavailable.</p>
      : <DataTable label="Demo orders" columns={['Order', 'Branch', 'Fulfillment', 'Payment', 'Total']}
        empty={current.orders.length ? undefined : 'No approved orders'}>
        {current.orders.map((order) => <tr key={order.reference}><td>{order.reference}</td><td>{order.branch}</td>
          <td>{order.fulfillment}</td><td>{order.payment}</td><td>{peso.format(Number(order.total_centavos) / 100)}</td></tr>)}
      </DataTable>}
  </section>
}

export default function InternalDemoRoutes() {
  if (!supabase) return <main className="content-section"><h1>Demo unavailable</h1><p>Check the protected demo connection.</p></main>
  return <Routes><Route element={<DemoLayout />}>
    <Route index element={<DemoCatalog />} />
    <Route path="shop" element={<DemoCatalog />} />
    <Route path="products/:productId" element={<DemoCatalog detail />} />
    <Route path="login" element={<DemoLogin />} />
    <Route path="admin/login" element={<DemoLogin workspace />} />
    <Route path="auth/callback" element={<AuthCallbackPage />} />
    <Route path="account/orders" element={<DemoOrders key="customer" />} />
    <Route path="admin" element={<DemoOrders key="admin" workspace />} />
    <Route path="admin/orders" element={<DemoOrders key="admin" workspace />} />
    <Route path="*" element={<p className="content-section">This operation is unavailable during the read-only demonstration.</p>} />
  </Route></Routes>
}
