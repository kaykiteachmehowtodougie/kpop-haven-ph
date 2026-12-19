import {
  canManageSuppliers, contactMethods, documentTypes, relationshipStatuses, supplierCountries, supplierCurrencies, supplierStatuses, supplierTypes,
  type ContactFields, type DocumentFields, type OfferFields, type Supplier, type SupplierActor, type SupplierProduct, type SupplierProfile, type SupplierStatus,
} from './model.ts'

export type SupplierCommand =
  | { type: 'create'; fields: SupplierProfile }
  | { type: 'profile'; id: string; fields: SupplierProfile }
  | { type: 'status'; id: string; status: SupplierStatus; reason: string }
  | { type: 'contact'; id: string; entryId?: string; fields: ContactFields }
  | { type: 'offer'; id: string; entryId?: string; fields: OfferFields }
  | { type: 'document'; id: string; entryId?: string; fields: DocumentFields }
type Outcome = { ok: false; message: string } | { ok: true; records: readonly Supplier[]; id: string }
type Context = { actor: SupplierActor | undefined; catalog: readonly SupplierProduct[]; at: string; key: string }

const invalid = (message: string): Outcome => ({ ok: false, message })
const emailOkay = (value: string) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
const phoneKey = (value: string) => value.replace(/\D/g, '')
const phoneOkay = (value: string) => !value || (/^\+?[\d ().-]+$/.test(value) && /^\d{7,15}$/.test(phoneKey(value)))
const integer = (value: string, minimum = 0) => !value || (/^\d{1,8}$/.test(value) && Number(value) >= minimum)
const clean = <T extends object>(fields: T): T => Object.fromEntries(Object.entries(fields).map(([key, value]) =>
  [key, typeof value === 'string' ? value.trim() : value])) as T
const includes = (values: readonly string[], value: string) => values.includes(value)
export function validDate(value: string) {
  if (!value) return true
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00.000Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validateProfile(fields: SupplierProfile, records: readonly Supplier[], id?: string) {
  if (!fields.legalName || fields.legalName.length > 160 || fields.tradingName.length > 160) return 'Enter a registered company name of up to 160 characters.'
  if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(fields.code)) return 'Use 2 to 24 letters, digits or hyphens for the supplier code.'
  if (records.some(supplier => supplier.id !== id && supplier.code.toUpperCase() === fields.code)) return 'That supplier code is already in use.'
  if (!includes(supplierTypes, fields.type) || !includes(supplierCountries, fields.country) ||
    !includes(supplierCurrencies, fields.currency)) return 'Select a valid supplier type, country and currency.'
  if (!emailOkay(fields.email) || !phoneOkay(fields.phone)) return 'Enter a valid business email and telephone number.'
  if (fields.website) {
    try {
      const address = new URL(fields.website)
      if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password || !address.hostname.includes('.')) throw new Error()
    } catch { return 'Enter a valid HTTP or HTTPS business website.' }
  }
  if (!integer(fields.leadDays) || !integer(fields.minimum, 1)) return 'Use whole days and a positive whole minimum quantity, or leave them blank.'
}

function activity(supplier: Supplier, context: Context, action: string, reason?: string): Supplier {
  return { ...supplier, updatedAt: context.at,
    activity: [...supplier.activity, { at: context.at, actor: context.actor?.id ?? '', action, reason }] }
}

function save(records: readonly Supplier[], supplier: Supplier): Outcome {
  return { ok: true, id: supplier.id, records: records.map(record => record.id === supplier.id ? supplier : record) }
}

export function applySupplierCommand(records: readonly Supplier[], command: SupplierCommand, context: Context): Outcome {
  if (!canManageSuppliers(context.actor)) return invalid('Verified Administrator access is required.')
  if (command.type === 'create' || command.type === 'profile') {
    const fields = clean(command.fields)
    fields.code = fields.code.toUpperCase()
    const id = command.type === 'profile' ? command.id : undefined
    const message = validateProfile(fields, records, id)
    if (message) return invalid(message)
    if (!id) {
      const supplier = activity({ ...fields, id: context.key, status: 'Under Review', createdAt: context.at,
        updatedAt: context.at, contacts: [], offers: [], documents: [], activity: [], history: [] }, context, 'Supplier created')
      return { ok: true, id: supplier.id, records: [...records, supplier] }
    }
    const supplier = records.find(record => record.id === id)
    return supplier ? save(records, activity({ ...supplier, ...fields }, context, 'Profile updated')) : invalid('Supplier record is unavailable.')
  }
  const supplier = records.find(record => record.id === command.id)
  if (!supplier) return invalid('Supplier record is unavailable.')
  if (command.type === 'status') {
    const reason = command.reason.trim()
    if (!includes(supplierStatuses, command.status) || supplier.status === command.status) return invalid('Choose a different valid supplier status.')
    if ((command.status === 'Inactive' || command.status === 'Archived') && !reason) return invalid('Enter a reason for deactivation or archival.')
    if (reason.length > 500) return invalid('Use a reason of 500 characters or fewer.')
    return save(records, activity({ ...supplier, status: command.status }, context, `Status changed from ${supplier.status} to ${command.status}`, reason))
  }
  if (command.type === 'contact') {
    const fields = clean(command.fields)
    if (!fields.name || !emailOkay(fields.email) || !phoneOkay(fields.phone) ||
      !includes(contactMethods, fields.method) || !['Active', 'Inactive'].includes(fields.status) ||
      (fields.primary && fields.status !== 'Active')) return invalid('Enter a contact name and valid details. A primary contact must be active.')
    const other = supplier.contacts.filter(item => item.id !== command.entryId)
    const email = fields.email.toLowerCase()
    const phone = phoneKey(fields.phone)
    if (other.some(item => item.name.toLowerCase() === fields.name.toLowerCase() ||
      (email && item.email.toLowerCase() === email) || (phone && phoneKey(item.phone) === phone))) return invalid('This supplier already has a contact with that name, email or telephone.')
    if (fields.primary && other.some(item => item.primary)) return invalid('This supplier already has a primary contact. Clear that designation first.')
    return saveEntry(records, supplier, 'contacts', { ...fields, id: command.entryId ?? context.key }, command.entryId, context, 'Contact')
  }
  if (command.type === 'document') {
    const fields = clean(command.fields)
    if (!includes(documentTypes, fields.type) || !fields.reference || !validDate(fields.issuedOn) ||
      !validDate(fields.expiresOn) || (fields.issuedOn && fields.expiresOn && fields.issuedOn > fields.expiresOn)) {
      return invalid('Enter a document reference and valid dates. Expiry must be on or after issue.')
    }
    return saveEntry(records, supplier, 'documents', { ...fields, id: command.entryId ?? context.key }, command.entryId, context, 'Document metadata')
  }
  const fields = clean(command.fields)
  const product = context.catalog.find(item => item.id === fields.productId && !item.archived)
  const variant = product?.variants.find(item => item.id === fields.variantId)
  if (!product || !variant) return invalid('Select an available product and one of its variants.')
  const amount = fields.currency === 'KRW' ? /^\d{1,10}$/ : /^\d{1,10}(?:\.\d{1,2})?$/
  if (!fields.code || !includes(supplierCurrencies, fields.currency) || !includes(relationshipStatuses, fields.status) ||
    !amount.test(fields.unitPrice) || !integer(fields.minimum, 1) || !integer(fields.leadDays) ||
    !fields.quotedOn || !validDate(fields.quotedOn)) return invalid('Enter a supplier product code, valid quoted price, quotation date and valid quantities.')
  if (supplier.offers.some(item => item.id !== command.entryId && item.productId === product.id && item.variantId === variant.id)) {
    return invalid('This supplier already has a relationship for that product variant.')
  }
  const earlier = supplier.offers.find(item => item.id === command.entryId)
  if (earlier && (earlier.productId !== product.id || earlier.variantId !== variant.id)) {
    return invalid('Create a separate association for a different product variant.')
  }
  return saveEntry(records, supplier, 'offers', { ...fields, id: command.entryId ?? context.key, supplierId: supplier.id,
    productName: product.name, variantName: variant.label,
    history: [...(earlier?.history ?? []), { at: context.at, actor: context.actor?.id ?? '', values: fields }],
  }, command.entryId, context, 'Product association')
}

type EntryGroup = 'contacts' | 'documents' | 'offers'
function saveEntry<K extends EntryGroup>(records: readonly Supplier[], supplier: Supplier, group: K,
  entry: Supplier[K][number], id: string | undefined, context: Context, label: string): Outcome {
  const entries = supplier[group]
  if (id && !entries.some(item => item.id === id)) return invalid('That supplier entry is unavailable.')
  const updated = id ? entries.map(item => item.id === id ? entry : item) : [...entries, entry]
  return save(records, activity({ ...supplier, [group]: updated }, context, `${label} ${id ? 'updated' : 'added'}`))
}
