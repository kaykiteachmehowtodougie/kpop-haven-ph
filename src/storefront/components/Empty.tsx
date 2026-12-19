import type { LucideIcon } from 'lucide-react'
import Button from './Button'

export default function Empty({
  icon: Icon,
  title,
  heading: Heading = 'h2',
  text,
  action,
  onAction,
}: {
  icon: LucideIcon
  title: string
  heading?: 'h1' | 'h2'
  text: string
  action?: string
  onAction?: () => void
}) {
  return (
    <div className="empty">
      <span>
        <Icon aria-hidden="true" />
      </span>
      <Heading>{title}</Heading>
      <p>{text}</p>
      {action && onAction && <Button onClick={onAction}>{action}</Button>}
    </div>
  )
}
