import { useState, type FormEvent, type HTMLInputTypeAttribute } from 'react'
import { Link } from 'react-router'
import {
  contactMethods, countryName, documentTypes, relationshipStatuses, supplierClassification, supplierCountries,
  supplierCurrencies, supplierTypes, type ContactFields, type DocumentFields, type OfferFields, type SupplierProduct, type SupplierProfile,
} from './model'

type FormResult = string | undefined
type EditorProps<T> = { initial?: T; save: (fields: T) => FormResult; cancel?: () => void }

export function SupplierField({ name, label, value, type = 'text', required, max = 200 }: {
  name: string; label: string; value?: string; type?: HTMLInputTypeAttribute; required?: boolean; max?: number
}) {
  return <label>{label}<input name={name} type={type} defaultValue={value} required={required} maxLength={max} /></label>
}

export function SupplierSelect({ name, label, options, value, empty, onChange, display }: {
  name: string; label: string; options: readonly string[]; value?: string; empty?: string
  onChange?: (value: string) => void; display?: (value: string) => string
}) {
  return <label>{label}<select name={name} {...(onChange ? { value, onChange: event => onChange(event.target.value) } : { defaultValue: value })} required={!empty}>
    {empty && <option value="">{empty}</option>}
    {options.map(item => <option key={item} value={item}>{display?.(item) ?? item}</option>)}
  </select></label>
}

function DetailsField({ name, label, value }: { name: string; label: string; value?: string }) {
  return <label>{label}<textarea name={name} defaultValue={value} rows={3} maxLength={500} /></label>
}

function useFormStatus<T>(save: EditorProps<T>['save'], read: (form: FormData) => T) {
  const [message, setMessage] = useState<FormResult>()
  return { message, submit: (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setMessage(save(read(new FormData(event.currentTarget))))
  } }
}

const formFields = <T,>(form: FormData) => Object.fromEntries(form) as T

export function SupplierProfileForm({ initial, save, back }: EditorProps<SupplierProfile> & { back: string }) {
  const form = useFormStatus(save, formFields<SupplierProfile>)
  const [country, setCountry] = useState(initial?.country ?? 'PH')
  return <form onSubmit={form.submit} className="supplier-editor" aria-label="Supplier profile form">
    <fieldset className="admin-form supplier-fields">
      <legend>General information</legend>
      <SupplierField name="code" label="Supplier code" required value={initial?.code} max={24} />
      <SupplierField name="legalName" label="Registered company name" required value={initial?.legalName} max={160} />
      <SupplierField name="tradingName" label="Trading name" value={initial?.tradingName} max={160} />
      <SupplierSelect name="type" label="Supplier type" options={supplierTypes} value={initial?.type ?? 'Other'} />
      <SupplierSelect name="country" label="Country" options={supplierCountries} value={country} onChange={setCountry} display={countryName} />
      <label>Classification<input readOnly value={supplierClassification(country)} /></label>
    </fieldset>
    <fieldset className="admin-form supplier-fields">
      <legend>Business contact</legend>
      <SupplierField name="contactPerson" label="Contact person" value={initial?.contactPerson} />
      <SupplierField name="email" label="Business email" type="email" value={initial?.email} />
      <SupplierField name="phone" label="Business telephone" type="tel" value={initial?.phone} />
      <SupplierField name="website" label="Website" type="url" value={initial?.website} />
      <DetailsField name="address" label="Business address" value={initial?.address} />
    </fieldset>
    <fieldset className="admin-form supplier-fields">
      <legend>Commercial information</legend>
      <SupplierSelect name="currency" label="Primary currency" options={supplierCurrencies} value={initial?.currency ?? 'PHP'} />
      <SupplierField name="paymentMethods" label="Accepted payment methods" value={initial?.paymentMethods} />
      <SupplierField name="paymentTerms" label="Payment terms" value={initial?.paymentTerms} />
      <SupplierField name="leadDays" label="Estimated lead time in days" type="number" value={initial?.leadDays} />
      <SupplierField name="minimum" label="Minimum order quantity" type="number" value={initial?.minimum} />
      <DetailsField name="notes" label="Internal notes" value={initial?.notes} />
    </fieldset>
    <fieldset className="admin-form supplier-fields">
      <legend>Product coverage</legend>
      <SupplierField name="artists" label="Artists and groups" value={initial?.artists} />
      <SupplierField name="categories" label="Product categories" value={initial?.categories} />
      <SupplierField name="editions" label="Editions and versions" value={initial?.editions} />
    </fieldset>
    {form.message && <p className="supplier-error" role="alert">{form.message}</p>}
    <div className="supplier-actions"><Link to={back} className="row-action">Cancel</Link>
      <button type="submit" className="row-action primary-action">{initial ? 'Save changes' : 'Create supplier'}</button></div>
  </form>
}

export function SupplierContactForm({ initial, save, cancel }: EditorProps<ContactFields>) {
  const form = useFormStatus(save, data => ({ ...formFields<ContactFields>(data), primary: data.has('primary') }))
  return <form className="admin-form supplier-fields supplier-editor" onSubmit={form.submit} aria-label="Supplier contact form">
    <SupplierField name="name" label="Contact name" required value={initial?.name} />
    <SupplierField name="position" label="Position" value={initial?.position} />
    <SupplierField name="email" label="Contact email" value={initial?.email} type="email" />
    <SupplierField name="phone" label="Contact telephone" value={initial?.phone} type="tel" />
    <SupplierSelect name="method" label="Preferred communication" options={contactMethods} value={initial?.method ?? 'Email'} />
    <SupplierSelect name="status" label="Contact status" options={['Active', 'Inactive']} value={initial?.status ?? 'Active'} />
    <label className="supplier-checkbox"><input name="primary" type="checkbox" defaultChecked={initial?.primary} /> Primary contact</label>
    <FormActions message={form.message} cancel={cancel} label="Save contact" />
  </form>
}

export function SupplierOfferForm({ initial, save, cancel, products }: EditorProps<OfferFields> & { products: readonly SupplierProduct[] }) {
  const form = useFormStatus(save, formFields<OfferFields>)
  const [productId, setProduct] = useState(initial?.productId ?? '')
  const [variantId, setVariant] = useState(initial?.variantId ?? '')
  const catalog = products.filter(product => !product.archived)
  const variants = catalog.find(item => item.id === productId)?.variants ?? []
  return <form className="admin-form supplier-fields supplier-editor" onSubmit={form.submit} aria-label="Supplier association form">
    <label>Product<select name="productId" value={productId} required onChange={event => { setProduct(event.target.value); setVariant('') }}>
      <option value="">Select a product</option>{catalog.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>Variant<select name="variantId" value={variantId} required onChange={event => setVariant(event.target.value)}>
      <option value="">Select a variant</option>{variants.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select></label>
    <SupplierField name="code" label="Supplier product code" value={initial?.code} required />
    <SupplierField name="description" label="Supplier description" value={initial?.description} />
    <SupplierField name="editions" label="Supplier version or edition" value={initial?.editions} />
    <SupplierField name="artists" label="Supported artists and groups" value={initial?.artists} />
    <SupplierField name="categories" label="Supplier product categories" value={initial?.categories} />
    <SupplierSelect name="currency" label="Quote currency" options={supplierCurrencies} value={initial?.currency ?? 'PHP'} />
    <SupplierField name="unitPrice" label="Quoted unit price" value={initial?.unitPrice} required />
    <SupplierField name="minimum" label="Quote minimum order" type="number" value={initial?.minimum} />
    <SupplierField name="leadDays" label="Quote lead time in days" type="number" value={initial?.leadDays} />
    <SupplierField name="quotedOn" label="Last quotation date" type="date" value={initial?.quotedOn} required />
    <SupplierSelect name="status" label="Relationship status" options={relationshipStatuses} value={initial?.status ?? 'Under Review'} />
    <FormActions message={form.message} cancel={cancel} label="Save association" />
  </form>
}

export function SupplierDocumentForm({ initial, save, cancel }: EditorProps<DocumentFields>) {
  const form = useFormStatus(save, formFields<DocumentFields>)
  return <form className="admin-form supplier-fields supplier-editor" onSubmit={form.submit} aria-label="Supplier documentation form">
    <SupplierSelect name="type" label="Document type" options={documentTypes} value={initial?.type ?? 'Business registration'} />
    <SupplierField name="reference" label="Document reference" value={initial?.reference} required />
    <SupplierField name="description" label="Document description" value={initial?.description} />
    <SupplierField name="issuedOn" label="Issue date" type="date" value={initial?.issuedOn} />
    <SupplierField name="expiresOn" label="Expiry date" type="date" value={initial?.expiresOn} />
    <FormActions message={form.message} cancel={cancel} label="Save document metadata" />
  </form>
}

function FormActions({ message, cancel, label }: { message?: string; cancel?: () => void; label: string }) {
  return <div className="supplier-form-tail">
    {message && <p className="supplier-error" role="alert">{message}</p>}
    <div className="supplier-actions">
      <button type="button" className="row-action" onClick={cancel}>Cancel</button>
      <button type="submit" className="row-action primary-action">{label}</button>
    </div>
  </div>
}
