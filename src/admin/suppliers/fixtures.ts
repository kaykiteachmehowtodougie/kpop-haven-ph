import type { Supplier, SupplierProduct, SupplierProfile } from './model.ts'

const defaults: SupplierProfile = {
  code: '', legalName: '', tradingName: '', type: 'Other', country: 'PH', currency: 'PHP', contactPerson: '', email: '', phone: '',
  website: '', address: '', paymentMethods: '', paymentTerms: '', leadDays: '', minimum: '', notes: '', artists: '', categories: '', editions: '',
}

export function supplierFixtures(catalog: readonly SupplierProduct[]): Supplier[] {
  const base = { ...defaults, createdAt: '2026-12-12T10:00:00+08:00', updatedAt: '2026-12-12T10:00:00+08:00', contacts: [],
    offers: [], documents: [], activity: [{ at: '2026-12-12T10:00:00+08:00', actor: 'Fictional fixture', action: 'Sample profile added' }], history: [] }
  const suppliers: Supplier[] = [
    { ...base, id: 'supplier-fable', code: 'DEMO-PH-01', legalName: 'Fable Island Merch Trading', tradingName: 'Fable Island Merch',
      country: 'PH', type: 'Local reseller', status: 'Active', contactPerson: 'Ari Sample', email: 'ari@fable-island.example',
      address: 'Fictional business address, Bacolod, Philippines', paymentMethods: 'Bank transfer (sample)',
      leadDays: '5', notes: 'Sample supplier profile for reviewing the directory.', categories: 'Albums and collectibles',
      contacts: [
        { id: 'contact-fable-1', name: 'Ari Sample', position: 'Sales contact', email: 'ari@fable-island.example', phone: '',
          method: 'Email', primary: true, status: 'Active' },
        { id: 'contact-fable-2', name: 'Bea Sample', position: 'Documentation contact', email: 'bea@fable-island.example', phone: '',
          method: 'Email', primary: false, status: 'Active' },
      ],
      documents: [{ id: 'document-fable-1', type: 'Business registration', reference: 'DEMO-REG-01', description: 'Fictional metadata only',
        issuedOn: '2026-01-10', expiresOn: '' }],
      history: [
        { section: 'Purchase orders', reference: 'SAMPLE-PO-01', description: 'Draft reference for layout review' },
        { section: 'Goods receiving', reference: 'SAMPLE-GR-01', description: 'Partial receipt example' },
        { section: 'Supplier payments', reference: 'SAMPLE-SP-01', description: 'Supplier payment reference kept separate from customer collections' },
        { section: 'Communications', reference: 'SAMPLE-COM-01', description: 'Quotation follow-up example' },
        { section: 'Quality inspections', reference: 'SAMPLE-QI-01', description: 'Packaging inspection example' },
        { section: 'Supplier performance', reference: 'SAMPLE-PERF-01', description: 'On-time delivery summary example' },
      ],
    },
    { ...base, id: 'supplier-paper', code: 'DEMO-KR-01', legalName: 'Paper Orbit Music Supply', tradingName: 'Paper Orbit',
      country: 'KR', type: 'Music retailer', currency: 'KRW', status: 'Under Review', website: 'https://paper-orbit.example',
      artists: 'Fictional artist coverage pending review', categories: 'Albums', editions: 'Standard and limited editions',
      createdAt: '2026-12-16T09:00:00+08:00', updatedAt: '2026-12-16T09:00:00+08:00',
      activity: [{ ...base.activity[0], at: '2026-12-16T09:00:00+08:00' }] },
    { ...base, id: 'supplier-cedar', code: 'DEMO-US-01', legalName: 'Cedar Note Merchandise', country: 'US',
      type: 'Merchandise distributor', currency: 'USD', status: 'Inactive', updatedAt: '2026-12-17T14:00:00+08:00',
      activity: [...base.activity, { at: '2026-12-17T14:00:00+08:00', actor: 'Fictional fixture',
        action: 'Status changed from Active to Inactive', reason: 'Historical profile example' }] },
  ]
  const product = catalog[0]
  const variant = product?.variants[0]
  if (product && variant) {
    for (const supplier of suppliers.slice(0, 2)) supplier.offers = [{ id: 'offer-' + supplier.id, supplierId: supplier.id,
      productId: product.id, variantId: variant.id, productName: product.name, variantName: variant.label,
      code: supplier.code + '-SAMPLE', description: 'Fictional quote for a sample catalog variant', currency: supplier.currency,
      unitPrice: supplier.currency === 'KRW' ? '18000' : '700.00', minimum: '2', leadDays: '7',
      quotedOn: '2026-12-16', status: supplier.status === 'Active' ? 'Active' : 'Under Review',
      history: [{ at: supplier.createdAt, actor: 'Fictional fixture', values: {
        productId: product.id, variantId: variant.id, code: supplier.code + '-SAMPLE', description: 'Fictional catalog association',
        currency: supplier.currency, unitPrice: supplier.currency === 'KRW' ? '18000' : '700.00', minimum: '2', leadDays: '7',
        quotedOn: '2026-12-16', status: supplier.status === 'Active' ? 'Active' : 'Under Review',
      } }] }]
  }
  return suppliers
}
