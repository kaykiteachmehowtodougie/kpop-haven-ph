import type { ComponentPropsWithRef } from 'react'
import type { LucideIcon } from 'lucide-react'

type Props = ComponentPropsWithRef<'button'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'icon' | 'danger'
  icon?: LucideIcon
}

export default function Button({ children, variant = 'primary', icon: Icon, className = '', type = 'button', ...props }: Props) {
  return (
    <button type={type} className={'btn btn-' + variant + ' ' + className} {...props}>
      {Icon && <Icon size={17} aria-hidden="true" />}
      {children}
    </button>
  )
}
