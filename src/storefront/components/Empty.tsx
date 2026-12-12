import type { LucideIcon } from 'lucide-react'
import Button from './Button'

export default function Empty({
  icon: Icon,
  title,
  text,
  action,
  onAction,
}: {
  icon: LucideIcon
  title: string
  text: string
  action: string
  onAction: () => void
}) {
  return (
    <div className="empty">
      <span>
        <Icon aria-hidden="true" />
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      <Button onClick={onAction}>{action}</Button>
    </div>
  )
}
