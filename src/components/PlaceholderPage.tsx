import type { ReactNode } from 'react'
import { usePageTitle } from '../hooks/usePageTitle'

type Props = {
  title: string
  children: ReactNode
}

export default function PlaceholderPage({ title, children }: Props) {
  usePageTitle(title)

  return (
    <section className="placeholder" aria-labelledby="page-title">
      <h1 id="page-title">{title}</h1>
      <div className="placeholder-card">
        <strong>Feature preview</strong>
        <div>{children}</div>
      </div>
    </section>
  )
}
