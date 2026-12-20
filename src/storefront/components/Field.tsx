import type { FormEvent } from 'react'
import { phoneDigits } from '../../utils/phone'
import PasswordInput from '../../components/PasswordInput'

export default function Field({
  label,
  name,
  placeholder,
  type = 'text',
  required = true,
  value,
  onChange,
  defaultValue,
  autoComplete,
  maxLength,
  phone,
}: {
  label: string
  name: string
  placeholder?: string
  type?: string
  required?: boolean
  value?: string
  defaultValue?: string
  autoComplete?: string
  maxLength?: number
  onChange?: (v: string) => void
  phone?: boolean
}) {
  const Input = type === 'password' ? PasswordInput : 'input'
  return (
    <label className="field">
      <span>
        {label}
        {required && <i aria-hidden="true">*</i>}
      </span>
      <Input
        name={name}
        {...(type === 'password' ? { 'aria-label': label } : { type })}
        placeholder={placeholder}
        value={value}
        defaultValue={defaultValue}
        autoComplete={autoComplete}
        maxLength={maxLength}
        required={required}
        {...(phone ? {
          inputMode: 'numeric' as const,
          onInput: (event: FormEvent<HTMLInputElement>) => { event.currentTarget.value = phoneDigits(event.currentTarget.value) },
        } : {})}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      />
    </label>
  )
}
