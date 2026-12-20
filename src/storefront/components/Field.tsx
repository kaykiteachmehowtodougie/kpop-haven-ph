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
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      />
    </label>
  )
}
