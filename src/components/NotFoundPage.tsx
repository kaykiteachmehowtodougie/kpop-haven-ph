import { Link } from 'react-router'
import { usePageTitle } from '../hooks/usePageTitle'

export default function NotFoundPage({ admin = false }: { admin?: boolean }) {
  usePageTitle('Page not found')

  return (
    <section className="placeholder" aria-labelledby="page-title">
      <h1 id="page-title">Page not found</h1>
      <div className="placeholder-card">
        <p>Check the address or return to the {admin ? 'dashboard overview' : 'storefront'}.</p>
        <Link className="button" to={admin ? '/admin' : '/'}>
          {admin ? 'Dashboard overview' : 'Storefront home'}
        </Link>
      </div>
    </section>
  )
}
