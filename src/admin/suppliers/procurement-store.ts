import { useSyncExternalStore } from 'react'
import { demoProducts } from '../demo'
import { supplierFixtures } from './fixtures'
import { applyProcurement, emptyProcurement, procurementDay, type ProcurementCommand, type ProcurementContext, type QuoteInput } from './quotation'

const today = procurementDay()
const suppliers = supplierFixtures(demoProducts)
const context = { actor: { id: 'Fictional fixture', role: 'admin', active: true, verified: true }, suppliers, catalog: demoProducts,
  today, at: new Date().toISOString() }

function seed() {
  let state = emptyProcurement
  function add(command: ProcurementCommand, key: string) {
    const result = applyProcurement(state, command, { ...context, key })
    if ('state' in result) state = result.state
  }
  add({ type: 'rate', fields: { base: 'KRW', rate: '0.04123', effectiveOn: today, source: 'Fictional sample',
    evidence: 'DEMO-FX-KRW' } }, 'fixture-krw')
  add({ type: 'rate', fields: { base: 'USD', rate: '52.3456', effectiveOn: today, source: 'Fictional sample',
    evidence: 'DEMO-FX-USD' } }, 'fixture-usd')
  for (const supplier of suppliers) {
    const relation = supplier.offers[0]
    if (!relation) continue
    const fields: QuoteInput = { reference: supplier.code + '-Q1', supplierId: supplier.id, relationshipId: relation.id,
      unitPrice: relation.unitPrice, currency: relation.currency, rateId: relation.currency === 'KRW' ? 'fixture-krw' : '',
      minimum: '2', available: '25', leadDays: relation.leadDays, terms: 'Fictional bank transfer terms',
      quotedOn: today, validFrom: today, validUntil: '2099-12-31', shippingInfo: 'Fictional supplier shipment',
      shipping: '', handling: '0', other: '', otherInfo: '', documentReference: '',
      supplierNotes: '', evaluationNotes: '', status: supplier.status === 'Active' ? 'Active' : 'Under Review' }
    add({ type: 'quote', fields }, 'fixture-quote-' + supplier.id)
  }
  return state
}

let state = seed()
const listeners = new Set<() => void>()
const snapshot = () => state
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useProcurement = () => useSyncExternalStore(subscribe, snapshot)
export type WorkspaceProcurement = Omit<ProcurementContext, 'key' | 'at'>

export function dispatchProcurement(context: WorkspaceProcurement, command: ProcurementCommand) {
  const result = applyProcurement(state, command, { ...context, key: crypto.randomUUID(), at: new Date().toISOString() })
  if ('error' in result) return result.error
  state = result.state
  listeners.forEach(listener => listener())
}
