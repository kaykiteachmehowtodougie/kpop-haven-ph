import { useState, type InputHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'

export default function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false)
  return <span className="password-input">
    <input {...props} type={shown ? 'text' : 'password'} />
    <button type="button" className="password-eye" disabled={props.disabled} aria-pressed={shown}
      aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>
      {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
    </button>
  </span>
}
