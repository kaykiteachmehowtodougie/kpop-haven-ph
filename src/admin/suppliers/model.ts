export const supplierTypes = ['Manufacturer', 'Official distributor', 'Authorized wholesaler', 'Music retailer',
  'Merchandise distributor', 'Importer', 'Local reseller', 'Other'] as const
export const supplierStatuses = ['Active', 'Inactive', 'Under Review', 'Archived'] as const
export const supplierCurrencies = ['PHP', 'KRW', 'USD'] as const
export const contactMethods = ['Email', 'Telephone', 'Website', 'Other'] as const
export const relationshipStatuses = ['Active', 'Under Review', 'Inactive'] as const
export const documentTypes = ['Business registration', 'Supplier authorization', 'Authenticity certificate', 'Product authenticity'] as const
export const historySections = ['Purchase orders', 'Goods receiving', 'Supplier payments', 'Communications',
  'Quality inspections', 'Supplier performance'] as const

export type SupplierType = typeof supplierTypes[number]
export type SupplierStatus = typeof supplierStatuses[number]
export type SupplierCurrency = typeof supplierCurrencies[number]
export type SupplierProfile = {
  code: string; legalName: string; tradingName: string; type: SupplierType; country: string
  contactPerson: string; email: string; phone: string; website: string; address: string
  currency: SupplierCurrency; paymentMethods: string; paymentTerms: string; leadDays: string; minimum: string
  notes: string; artists: string; categories: string; editions: string
}
export type ContactFields = {
  name: string; position: string; email: string; phone: string; method: typeof contactMethods[number]
  primary: boolean; status: 'Active' | 'Inactive'
}
export type OfferFields = {
  productId: string; variantId: string; code: string; description: string; currency: SupplierCurrency
  unitPrice: string; minimum: string; leadDays: string; quotedOn: string; status: typeof relationshipStatuses[number]
  editions?: string; artists?: string; categories?: string
}
export type DocumentFields = {
  type: typeof documentTypes[number]; reference: string; description: string; issuedOn: string; expiresOn: string
}
export type SupplierContact = ContactFields & { id: string }
export type SupplierOffer = OfferFields & { id: string; supplierId: string; productName: string; variantName: string
  history?: { at: string; actor: string; values: OfferFields }[] }
export type SupplierDocument = DocumentFields & { id: string }
export type SupplierActivity = { at: string; actor: string; action: string; reason?: string }
export type SupplierHistory = { section: typeof historySections[number]; reference: string; description: string }
export type Supplier = SupplierProfile & {
  id: string; status: SupplierStatus; createdAt: string; updatedAt: string; contacts: SupplierContact[]
  offers: SupplierOffer[]; documents: SupplierDocument[]; activity: SupplierActivity[]; history: SupplierHistory[]
}
export type SupplierActor = { id: string; role: string; active: boolean; verified: boolean }
export type SupplierProduct = { id: string; name: string; archived?: boolean; variants: { id: string; label: string }[] }
export type DirectoryFilters = {
  query: string; type: string; country: string; currency: string; status: string; sort: 'name' | 'added' | 'updated'
}

// ISO 3166-1 alpha-2 codes. ISO names are displayed through Intl rather than stored as identifiers.
const codes = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
const countryNames = new Intl.DisplayNames(['en-PH'], { type: 'region' })
export const countryName = (code: string) => countryNames.of(code) ?? code
export const supplierCountries = codes.split(' ').sort((a, b) => countryName(a).localeCompare(countryName(b)))
export const supplierClassification = (country: string) => country === 'PH' ? 'Local' : 'International'
export const procurementEligible = (supplier: Pick<Supplier, 'status'>) => supplier.status === 'Active'
export const canManageSuppliers = (actor: SupplierActor | undefined) => actor?.role === 'admin' && actor.active && actor.verified
export const supplierName = (supplier: SupplierProfile) => supplier.tradingName || supplier.legalName

export function listSuppliers(records: readonly Supplier[], filters: DirectoryFilters) {
  const search = filters.query.trim().toLowerCase()
  return records.filter(supplier => {
    const text = [supplier.code, supplier.legalName, supplier.tradingName, countryName(supplier.country)].join(' ').toLowerCase()
    return text.includes(search) && (!filters.type || filters.type === supplier.type) &&
      (!filters.country || filters.country === supplier.country) && (!filters.currency || filters.currency === supplier.currency) &&
      (!filters.status || filters.status === supplier.status)
  }).sort((a, b) => {
    const byName = supplierName(a).localeCompare(supplierName(b)) || a.code.localeCompare(b.code)
    if (filters.sort === 'added') return Date.parse(b.createdAt) - Date.parse(a.createdAt) || byName
    if (filters.sort === 'updated') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || byName
    return byName
  })
}
