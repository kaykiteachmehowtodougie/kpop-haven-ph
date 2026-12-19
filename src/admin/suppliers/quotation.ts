import { canManageSuppliers, procurementEligible, supplierCurrencies, supplierName,
  type Supplier, type SupplierActor, type SupplierCurrency, type SupplierDocument, type SupplierProduct } from './model.ts'
import { validDate } from './operations.ts'
import { convertCentavos, validMoney, validRate } from './quote-money.ts'

export const quoteStatuses = ['Draft', 'Submitted', 'Under Review', 'Active', 'Expired', 'Superseded', 'Rejected'] as const
export type QuoteStatus = typeof quoteStatuses[number]
export type RateInput = { base: SupplierCurrency; rate: string; effectiveOn: string; source: string; evidence: string }
export type Rate = RateInput & { id: string; target: 'PHP'; recordedAt: string; actor: string; status: 'Active' | 'Retired' }
export type QuoteInput = {
  reference: string; supplierId: string; relationshipId: string; unitPrice: string; currency: SupplierCurrency; rateId: string
  minimum: string; available: string; leadDays: string; terms: string; quotedOn: string; validFrom: string; validUntil: string
  shippingInfo: string; shipping: string; packaging?: string; handling: string; other: string; otherInfo: string; documentReference: string
  supplierNotes: string; evaluationNotes: string; status: QuoteStatus
}
export type Quote = Readonly<QuoteInput & {
  id: string; family: string; version: number; priorId?: string; recordedAt: string; actor: string; supplierName: string
  productId: string; variantId: string; productName: string; variantName: string; supplierCode: string; fx: Readonly<Rate>
  authenticityDocument?: Readonly<SupplierDocument>
}>
export type Equivalence = {
  id: string; productId: string; variantId: string; equivalentId: string; reason: string; at: string; actor: string
}
export type ComparisonInput = {
  productId: string; variantId: string; equivalenceId: string; date: string; units: string; historical: boolean
  maxMinimum: string; maxLead: string; minAvailable: string; validity: string; supplierStatus: string
  authenticity: string; terms: string; completeness: string; sort: string
}
export type ComparisonRow = {
  quote: Quote; supplierStatus: string; validity: string; authenticity: string; eligible: boolean; feasible: boolean
  unit: bigint; merchandise: bigint; shipping?: bigint; packaging?: bigint; handling?: bigint; other?: bigint
  knownTotal: bigint; estimate?: bigint; missing: string[]
}
export type Comparison = { id: string; input: ComparisonInput; rows: ComparisonRow[]; at: string; actor: string }
export type Preference = { id: string; comparisonId: string; quoteId: string; supplierId: string; reason: string; at: string; actor: string }
export type ProcurementState = {
  rates: readonly Rate[]; quotes: readonly Quote[]; equivalences: readonly Equivalence[]
  comparisons: readonly Comparison[]; preferences: readonly Preference[]
}
export type ProcurementContext = {
  actor: SupplierActor | undefined; suppliers: readonly Supplier[]; catalog: readonly SupplierProduct[]
  today: string; at: string; key: string
}
export type ProcurementCommand =
  | { type: 'rate'; fields: RateInput }
  | { type: 'retire'; id: string }
  | { type: 'quote'; fields: QuoteInput; priorId?: string }
  | { type: 'equivalence'; productId: string; variantId: string; equivalentId: string; reason: string }
  | { type: 'comparison'; input: ComparisonInput; preference?: { quoteId: string; reason: string } }
type Result = { state: ProcurementState } | { error: string }

export const emptyProcurement: ProcurementState = { rates: [], quotes: [], equivalences: [], comparisons: [], preferences: [] }
export const blankComparison = (date: string): ComparisonInput => ({
  productId: '', variantId: '', equivalenceId: '', units: '1', date, historical: false, maxMinimum: '', maxLead: '',
  minAvailable: '', validity: '', supplierStatus: '', authenticity: '', terms: '', completeness: '', sort: 'unit',
})
const isoDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' })
export const procurementDay = (value = new Date()) => isoDay.format(value)
const validDay = (day: string) => Boolean(day && validDate(day))
const whole = (value: string, min: number) => /^\d{1,8}$/.test(value) && Number(value) >= min
const optionalWhole = (value: string) => !value || whole(value, 0)
const chargeKeys = ['shipping', 'handling', 'other', 'packaging'] as const
const strings = <T extends object>(fields: T): T => Object.fromEntries(Object.entries(fields).map(([key, value]) =>
  [key, typeof value === 'string' ? value.trim() : value])) as T
const error = (message: string): Result => ({ error: message })
const lastVersion = (state: ProcurementState, quote: Quote) => !state.quotes.some(item => item.family === quote.family && item.version > quote.version)

export function effectiveQuoteStatus(state: ProcurementState, quote: Quote, day: string): QuoteStatus | 'Not yet valid' {
  const newer = state.quotes.some(item => item.family === quote.family && item.version > quote.version &&
    procurementDay(new Date(item.recordedAt)) <= day &&
    (item.status === 'Superseded' || (item.status === 'Active' && item.validFrom <= day)))
  if (newer) return 'Superseded'
  if (quote.status !== 'Active') return quote.status
  if (day > quote.validUntil) return 'Expired'
  if (day < quote.validFrom || day < procurementDay(new Date(quote.recordedAt))) return 'Not yet valid'
  return 'Active'
}

export function applyProcurement(state: ProcurementState, command: ProcurementCommand, context: ProcurementContext): Result {
  if (!context.actor || !canManageSuppliers(context.actor)) return error('Verified Administrator access is required.')
  const actor = context.actor.id
  if (command.type === 'rate') {
    const fields = strings(command.fields)
    if (!supplierCurrencies.includes(fields.base) || !validRate(fields.rate) || (fields.base === 'PHP' && fields.rate !== '1') ||
      !validDay(fields.effectiveOn) || fields.effectiveOn > context.today || !fields.source || !fields.evidence) {
      return error('Use a valid PHP-target rate, effective date on or before today, source and evidence. PHP identity is 1.')
    }
    const rate: Rate = { ...fields, id: context.key, target: 'PHP', recordedAt: context.at, actor, status: 'Active' }
    return { state: { ...state, rates: [...state.rates, rate] } }
  }
  if (command.type === 'retire') {
    if (!state.rates.some(item => item.id === command.id && item.status === 'Active')) return error('The active rate is unavailable.')
    return { state: { ...state, rates: state.rates.map(item => item.id === command.id ? { ...item, status: 'Retired' } : item) } }
  }
  if (command.type === 'equivalence') {
    const product = context.catalog.find(item => item.id === command.productId && !item.archived)
    const ids = [command.variantId, command.equivalentId]
    if (!product || !ids.every(id => product.variants.some(item => item.id === id)) || ids[0] === ids[1] || !command.reason.trim()) {
      return error('Choose two distinct variants of this product and document why they may be compared.')
    }
    if (state.equivalences.some(item => item.productId === product.id && ids.includes(item.variantId) && ids.includes(item.equivalentId))) {
      return error('This equivalence is already documented.')
    }
    const entry = { id: context.key, productId: product.id, variantId: ids[0], equivalentId: ids[1],
      reason: command.reason.trim(), at: context.at, actor }
    return { state: { ...state, equivalences: [...state.equivalences, entry] } }
  }
  if (command.type === 'quote') return saveQuote(state, command, context, actor)
  const rows = compareQuotes(state, context, command.input)
  if (!rows.length) return error('Choose a variant, date and quantity with comparable quotations.')
  const comparison = { id: context.key, input: { ...command.input }, rows, at: context.at, actor }
  const preference = command.preference
  const chosen = preference && rows.find(row => row.quote.id === preference.quoteId && row.eligible && row.feasible &&
    command.input.date === context.today)
  if (preference && (!chosen || !preference.reason.trim())) return error('Choose a currently eligible quotation for this quantity and enter a reason.')
  return { state: { ...state, comparisons: [...state.comparisons, comparison], preferences: chosen && preference
    ? [...state.preferences, { id: context.key + '-preference', comparisonId: comparison.id, quoteId: chosen.quote.id,
      supplierId: chosen.quote.supplierId, reason: preference.reason.trim(), at: context.at, actor }]
    : state.preferences } }
}

function saveQuote(state: ProcurementState, command: Extract<ProcurementCommand, { type: 'quote' }>,
  context: ProcurementContext, actor: string): Result {
  const fields = strings(command.fields)
  const prior = state.quotes.find(item => item.id === command.priorId)
  if (command.priorId && (!prior || !lastVersion(state, prior) || prior.relationshipId !== fields.relationshipId || prior.supplierId !== fields.supplierId)) {
    return error('Revise the latest version of the same supplier relationship.')
  }
  const supplier = context.suppliers.find(item => item.id === fields.supplierId)
  const relation = supplier?.offers.find(item => item.id === fields.relationshipId)
  const product = context.catalog.find(item => item.id === relation?.productId && !item.archived)
  const variant = product?.variants.find(item => item.id === relation?.variantId)
  if (!supplier || !relation || !product || !variant) return error('Choose an existing supplier and a valid product variant association.')
  if (['Inactive', 'Archived'].includes(supplier.status) || relation.status === 'Inactive' ||
    (fields.status === 'Active' && (!procurementEligible(supplier) || relation.status !== 'Active'))) {
    return error('This supplier or relationship cannot accept a quotation in the requested status.')
  }
  const baseReference = fields.reference.toUpperCase()
  if (!prior && (!/^[A-Z0-9][A-Z0-9-]{1,31}$/.test(baseReference) || state.quotes.some(item => item.reference === baseReference))) {
    return error('Enter a unique quotation reference using 2 to 32 letters, digits or hyphens.')
  }
  if (!supplierCurrencies.includes(fields.currency) || !validMoney(fields.unitPrice, fields.currency, true) ||
    !whole(fields.minimum, 1) || !optionalWhole(fields.available) || !optionalWhole(fields.leadDays) ||
    !chargeKeys.every(key => {
      const amount = fields[key]
      return !amount || validMoney(amount, fields.currency)
    }) || (fields.other && !fields.otherInfo)) {
    return error('Enter a positive unit price, whole quantities, valid charges and a description for any other charge.')
  }
  if (!quoteStatuses.includes(fields.status) || ![fields.quotedOn, fields.validFrom, fields.validUntil].every(validDay) ||
    fields.quotedOn > context.today || fields.quotedOn > fields.validFrom || fields.validFrom > fields.validUntil ||
    (fields.status === 'Active' && fields.validUntil < context.today)) return error('Check quotation date, validity period and status.')
  const rate = fields.rateId
    ? state.rates.find(item => item.id === fields.rateId && item.base === fields.currency && item.effectiveOn <= fields.quotedOn)
    : fields.currency === 'PHP' ? { base: 'PHP', rate: '1', target: 'PHP', id: 'identity-php', effectiveOn: fields.quotedOn,
      recordedAt: context.at, actor, source: 'PHP identity', evidence: 'Same-currency comparison', status: 'Active' } satisfies Rate : undefined
  if (!rate) return error('Select a recorded rate for this currency effective on or before the quotation date.')
  const document = supplier.documents.find(item => item.reference === fields.documentReference &&
    (item.type === 'Authenticity certificate' || item.type === 'Product authenticity'))
  if (fields.documentReference && !document) {
    return error('Select an authenticity document reference belonging to this supplier.')
  }
  const root = prior?.reference.split(':')[0] ?? baseReference
  const version = prior ? prior.version + 1 : 1
  const quote: Quote = { ...fields, id: context.key, family: prior?.family ?? context.key, version, priorId: prior?.id,
    reference: version === 1 ? root : root + ':' + version, recordedAt: context.at, actor, supplierName: supplierName(supplier),
    productId: product.id, variantId: variant.id, productName: product.name, variantName: variant.label, supplierCode: relation.code,
    fx: { ...rate }, authenticityDocument: document && { ...document } }
  return { state: { ...state, quotes: [...state.quotes, quote] } }
}

function buildRow(state: ProcurementState, context: ProcurementContext, input: ComparisonInput, quote: Quote): ComparisonRow {
  const supplier = context.suppliers.find(item => item.id === quote.supplierId)
  const relation = supplier?.offers.find(item => item.id === quote.relationshipId)
  const document = quote.authenticityDocument
  const authenticity = !document ? 'Missing' : (document.expiresOn && document.expiresOn < input.date) ||
    (document.issuedOn && document.issuedOn > input.date) ? 'Outside document dates' : 'Reference recorded'
  const validity = effectiveQuoteStatus(state, quote, input.date)
  const units = BigInt(input.units)
  const feasible = units >= BigInt(quote.minimum) && (!quote.available || units <= BigInt(quote.available))
  const merchandise = convertCentavos(quote.unitPrice, quote.fx.rate, units)
  const [shipping, handling, other, packaging] = chargeKeys.map(key => {
    const amount = quote[key]
    return amount ? convertCentavos(amount, quote.fx.rate) : undefined
  })
  const knownTotal = merchandise + (shipping ?? 0n) + (handling ?? 0n) + (other ?? 0n) + (packaging ?? 0n)
  const estimate = feasible && shipping !== undefined && handling !== undefined && other !== undefined ? knownTotal : undefined
  const missing = [
    !quote.shipping && 'Shipping charge', !quote.handling && 'Handling charge', !quote.other && 'Other charges',
    !quote.shippingInfo && 'Shipping details', !quote.terms && 'Payment terms', !quote.leadDays && 'Lead time',
    !quote.available && 'Available quantity', authenticity !== 'Reference recorded' && 'Authenticity documentation',
  ].filter((item): item is string => Boolean(item))
  const variant = context.catalog.find(item => item.id === quote.productId && !item.archived)?.variants.some(item => item.id === quote.variantId)
  return { quote, supplierStatus: supplier?.status ?? 'Unavailable', validity, authenticity,
    eligible: Boolean(supplier && procurementEligible(supplier) && relation?.status === 'Active' && variant && validity === 'Active'),
    feasible, unit: convertCentavos(quote.unitPrice, quote.fx.rate), merchandise, shipping, packaging, handling, other, knownTotal, estimate, missing }
}

export function compareQuotes(state: ProcurementState, context: ProcurementContext, input: ComparisonInput) {
  const product = context.catalog.find(item => item.id === input.productId && !item.archived)
  if (!canManageSuppliers(context.actor) || !product?.variants.some(item => item.id === input.variantId) ||
    !whole(input.units, 1) || !validDay(input.date) || ![input.maxMinimum, input.maxLead, input.minAvailable].every(optionalWhole)) return []
  const variants = [input.variantId]
  if (input.equivalenceId) {
    const equivalence = state.equivalences.find(item => item.id === input.equivalenceId && item.productId === input.productId &&
      [item.variantId, item.equivalentId].includes(input.variantId))
    if (!equivalence) return []
    const otherVariant = equivalence.variantId === input.variantId ? equivalence.equivalentId : equivalence.variantId
    if (!product.variants.some(item => item.id === otherVariant)) return []
    variants.push(otherVariant)
  }
  const byNumber = (a: string, b: string) => Number(a || Infinity) - Number(b || Infinity)
  return state.quotes.filter(item => item.productId === input.productId && variants.includes(item.variantId))
    .map(item => buildRow(state, context, input, item)).filter(row =>
      (input.historical || row.eligible) && (!input.maxMinimum || Number(row.quote.minimum) <= Number(input.maxMinimum)) &&
      (!input.maxLead || (row.quote.leadDays && Number(row.quote.leadDays) <= Number(input.maxLead))) &&
      (!input.minAvailable || (row.quote.available && Number(row.quote.available) >= Number(input.minAvailable))) &&
      (!input.validity || row.validity === input.validity) && (!input.supplierStatus || row.supplierStatus === input.supplierStatus) &&
      (!input.authenticity || row.authenticity === input.authenticity) &&
      (!input.terms || row.quote.terms.toLowerCase().includes(input.terms.trim().toLowerCase())) &&
      (!input.completeness || (input.completeness === 'Complete') === (row.missing.length === 0)))
    .sort((a, b) => input.sort === 'lead' ? byNumber(a.quote.leadDays, b.quote.leadDays)
      : input.sort === 'minimum' ? byNumber(a.quote.minimum, b.quote.minimum) : moneyOrder(a.unit, b.unit))
}

export const moneyOrder = (left: bigint, right: bigint) => left < right ? -1 : left > right ? 1 : 0
