import { Sparkles } from 'lucide-react'
import { Link } from 'react-router'

export default function Logo() {
  return (
    <Link className="logo" to="/" aria-label="K-POP HAVEN PH home">
      <span className="logo-orbit">
        <Sparkles size={16} aria-hidden="true" />
      </span>
      <span>
        KPOP <b>HAVEN</b>
        <small>PH</small>
      </span>
    </Link>
  )
}
