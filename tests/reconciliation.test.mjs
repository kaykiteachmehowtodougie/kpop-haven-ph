import assert from 'node:assert/strict'
import test from 'node:test'
import { paymentAdmin as admin, paymentCustomer as customer, paymentStaff as staff } from '../src/features/payment-preview/service.ts'
import { manilaDay } from '../src/features/support/calendar.ts'
import { discrepancyTypes, emptyFilters, filteredSlices, totals } from '../src/features/reconciliation/model.ts'
import { reconciliationExport, reconciliationReport } from '../src/features/reconciliation/reports.ts'
import { createReconciliation } from '../src/features/reconciliation/service.ts'

const clock = new Date('2026-12-16T10:00:00.000Z')
const empty = () => ({ accounts:[],orders:[],receipts:[],refunds:[],wallet:[] })
const fresh = (facts = empty()) => createReconciliation(() => clock, () => facts)
const note = {note:'Fictional reconciliation evidence reviewed.',evidence:'DEMO-EVIDENCE-PRIVATE'}
const draft = overrides => ({
  kind:'receipt',method:'bank_transfer',account:'DEMO-BANK-DESK v1',amount:500,at:'2026-12-15T02:00:00Z',
  evidence:'DEMO-STATEMENT-PRIVATE',notes:'Fictional statement source.',reference:'DEMO-NEW-REFERENCE',order:'',refund:'',...overrides,
})
const day = (service, name = 'reviewDay') => {
  const snapshot = service.read(admin)
  return snapshot.days.find(row => row.day === snapshot[name])
}
const register = (service, id) => service.read(admin).register.find(row => row.receipt.id === 'PROVIDER-' + id)
const cases = service => day(service).slices.flatMap(row => row.cases)

test('exact Manila boundaries and centavo totals keep receipts, refunds and discrepancies separate', () => {
  const service = fresh()
  assert.equal(manilaDay('2026-12-14T15:59:59.999Z'),'2026-12-14')
  assert.equal(manilaDay('2026-12-14T16:00:00.000Z'),'2026-12-15')
  const clean = totals(day(service,'cleanDay').slices)
  assert.deepEqual([clean.actualGross,clean.verifiedGross,clean.actualRefund,clean.recordedRefund,clean.actualNet,clean.unexplained],
    [30001,30001,100,100,29901,0])
  const review = totals(day(service).slices)
  assert.deepEqual([review.actualGross,review.verifiedGross,review.partial,review.outstandingExcess,review.unmatched,review.explained,review.unexplained],
    [31409,69915,20010,200,9799,1500,-39905])
})

test('account versions, providers and branches partition the centralized organization totals', () => {
  const original = fresh()
  const all = original.read(admin).days
  const phase = day(original)
  for (const field of ['actualGross','actualRefund','verifiedGross','recordedRefund','applied','unmatched']) {
    const branchGroups = ['Silay','Talisay','Bacolod','Unattributed'].map(branch =>
      totals(filteredSlices(all,{...emptyFilters,from:phase.day,to:phase.day,branch}))[field])
    assert.equal(branchGroups.reduce((sum,value) => sum + value,0),totals(phase.slices)[field])
  }
  assert.equal(totals(filteredSlices(all,{...emptyFilters,method:'gcash',account:'DEMO-ARCHIVE-DESK v2'})).actualGross,800)
  assert.equal(totals(filteredSlices(all,{...emptyFilters,method:'gcash',account:'DEMO-GCASH-DESK v1'})).actualGross,37500)
  assert.equal(register(original,'UNKNOWN').match,undefined)
})

test('provider input is independent, strict about the account and duplicate identity, and preserves all discrepancy classes', () => {
  const service = fresh()
  const before = totals(day(service).slices).actualGross
  assert.throws(() => service.record(admin,draft({account:'DEMO-MAYA-DESK v1'})),/account/)
  assert.throws(() => service.record(admin,draft({reference:'REAL-123'})),/reference/)
  assert.throws(() => service.record(admin,draft({reference:'demo-supplement',method:'maya',account:'DEMO-MAYA-DESK v1'})),/already recorded/)
  assert.equal(totals(day(service).slices).actualGross,before)
  assert.deepEqual([...new Set(cases(service).map(row => row.type))].sort(),[...discrepancyTypes].sort())
  service.record(admin,draft())
  const inserted = service.read(admin).register.find(row => row.receipt.reference === 'DEMO-NEW-REFERENCE')
  assert.equal(inserted.status,'Unidentified')
  assert.equal(inserted.receipt.actor,'Demo Administrator')
  assert.equal(totals(day(service).slices).actualGross,before+500)
})

test('weak supplement suggestions never allocate without Admin approval and exact-reference mismatches remain unresolved', () => {
  const service = fresh()
  const row = register(service,'SUPPLEMENT')
  assert.deepEqual(row.suggestions[0],{order:'REC-ORDER-PARTIAL',target:'',strength:'Outstanding amount',amount:1000})
  assert.equal(register(service,'CENT').suggestions[0].strength,'Exact reference')
  const before = totals(day(service).slices)
  const match = {kind:'match',order:'REC-ORDER-PARTIAL',confirmed:true,...note}
  assert.throws(() => service.investigate(staff,row.receipt.id,match),/Administrator/)
  assert.throws(() => service.investigate(admin,row.receipt.id,{...match,confirmed:false}),/Confirm/)
  service.investigate(staff,row.receipt.id,{kind:'assign',...note})
  assert.equal(register(service,'SUPPLEMENT').status,'Under Investigation')
  assert.equal(register(service,'SUPPLEMENT').reviewer,'Demo Talisay Staff')
  service.investigate(admin,row.receipt.id,match)
  assert.throws(() => service.investigate(admin,row.receipt.id,match),/unresolved/)
  const after = totals(day(service).slices)
  assert.deepEqual([after.actualGross,after.verifiedGross,after.applied,after.unmatched],
    [before.actualGross,before.verifiedGross+1000,before.applied+1000,before.unmatched-1000])
  assert.throws(() => service.investigate(admin,'PROVIDER-CENT',{...match,order:'REC-ORDER-CENT',target:'CENT'}),/conflicts/)
  assert.throws(() => service.investigate(admin,'PROVIDER-WRONG',{...match,order:'REC-ORDER-WRONG',target:'WRONG'}),/conflicts/)
  assert.equal(register(service,'CENT').status,'Unidentified')
  assert.equal(register(service,'SUPPLEMENT').audit.length,2)
  service.record(admin,draft({amount:1000,method:'maya',account:'DEMO-MAYA-DESK v1'}))
  const second = service.read(admin).register.find(item => item.receipt.reference === 'DEMO-NEW-REFERENCE')
  assert.throws(() => service.investigate(admin,second.receipt.id,match),/balance/)
})

test('a confirmed actual outflow can refund an unidentified receipt once without deleting its history', () => {
  const service = fresh()
  const row = register(service,'UNKNOWN')
  service.investigate(admin,row.receipt.id,{kind:'note',...note})
  service.record(admin,draft({kind:'refund',reference:'DEMO-REFUND-OUTFLOW'}))
  const target = service.read(admin).providerRefunds.find(item => item.reference === 'DEMO-REFUND-OUTFLOW').id
  service.investigate(admin,row.receipt.id,{kind:'refund',target,confirmed:true,...note})
  assert.throws(() => service.investigate(admin,row.receipt.id,{kind:'refund',target,confirmed:true,...note}),/unresolved/)
  const updated = register(service,'UNKNOWN')
  assert.deepEqual([updated.status,updated.receipt.amount,updated.audit.length],['Refunded',500,2])
  const amount = totals(day(service).slices)
  assert.deepEqual([amount.actualRefund,amount.unmatched,amount.explained],[500,9299,1000])
})

test('a later source verification does not double-count an approved reconciliation allocation', () => {
  const facts = empty()
  const service = fresh(facts)
  service.investigate(admin,'PROVIDER-SUPPLEMENT',{kind:'match',order:'REC-ORDER-PARTIAL',confirmed:true,...note})
  const before = totals(day(service).slices)
  facts.receipts.push({id:'LATE-VERIFIED',method:'maya',account:'DEMO-MAYA-DESK v1',reference:'DEMO-SUPPLEMENT',
    order:'REC-ORDER-PARTIAL',branch:'Talisay',at:'2026-12-15T02:00:00Z',amount:1000,applied:1000,partial:false,excess:0,openExcess:0})
  const after = totals(day(service).slices)
  assert.deepEqual([after.actualGross,after.verifiedGross,after.applied],[before.actualGross,before.verifiedGross,before.applied])
  facts.receipts[0].amount = 1001
  assert.ok(cases(service).some(item => item.id === 'later-conflict-PROVIDER-SUPPLEMENT'))
})

test('wallet activity is excluded from gross and net external collections', () => {
  const facts = empty()
  const service = fresh(facts)
  const before = totals(day(service).slices)
  for (const [kind,amount] of [['issuance',150001],['consumption',119901],['adjustment',-1],['restoration',400]]) {
    facts.wallet.push({ id:kind,kind,amount,at:'2026-12-15T02:00:00Z',branch:'Talisay' })
  }
  const observed = totals(day(service).slices)
  assert.deepEqual([observed.walletIssue,observed.walletUse,observed.adjustment,observed.walletRestore],[150001,119901,-1,400])
  assert.deepEqual([observed.actualGross,observed.actualNet,observed.recordedNet],[before.actualGross,before.actualNet,before.recordedNet])
})

test('staff prepares only its assigned branch and cannot approve, see other cases or export organization rows', () => {
  const service = fresh()
  const selected = day(service).day
  assert.throws(() => service.read(customer),/workspace/)
  assert.throws(() => service.record(staff,draft({order:'REC-ORDER-CENT'})),/scope/)
  assert.throws(() => service.record(staff,draft({order:''})),/scope/)
  assert.throws(() => service.reviewDay(staff,selected,'approve',note),/Administrator/)
  const snapshot = service.read(staff)
  assert.ok(snapshot.orders.every(row => row.branch === 'Talisay'))
  assert.ok(snapshot.register.some(row => row.receipt.id === 'PROVIDER-SUPPLEMENT'))
  assert.doesNotMatch(JSON.stringify(snapshot),/PROVIDER-UNKNOWN|PROVIDER-EXCESS/)
  assert.deepEqual(snapshot.days,[])
  service.submitBranch(staff,selected,note)
  assert.equal(service.read(admin).preparation[0].notes[0].branch,'Talisay')
})

test('explained differences stay unresolved, and only an exact clean day freezes an approval snapshot', () => {
  const facts = empty()
  const service = fresh(facts)
  const blocked = day(service).day
  service.reviewDay(admin,blocked,'submit',note)
  const item = cases(service).find(row => row.id === 'amount-PROVIDER-CENT')
  service.annotate(admin,item.id,'explain',note)
  assert.equal(cases(service).find(row => row.id === item.id).status,'Explained')
  assert.throws(() => service.annotate(admin,item.id,'resolve',note),/evidence workflow/)
  assert.throws(() => service.reviewDay(admin,blocked,'approve',note),/resolve/)
  const clean = day(service,'cleanDay').day
  assert.throws(() => service.reviewDay(admin,clean,'approve',note),/Review/)
  service.reviewDay(admin,clean,'submit',note)
  service.reviewDay(admin,clean,'approve',note)
  const frozen = day(service,'cleanDay')
  assert.equal(frozen.state,'Approved')
  assert.equal(frozen.history.length,2)
  assert.throws(() => service.record(admin,draft({at:clean+'T03:00:00Z'})),/frozen/)
  facts.wallet.push({id:'new-wallet',at:clean+'T03:00:00Z',branch:'Silay',amount:1,kind:'issuance'})
  const updated = day(service,'cleanDay')
  assert.equal(updated.changesPending,true)
  assert.deepEqual(updated.slices,frozen.slices)
})

test('shared export rows honor all filters and omit private reference, evidence and investigation text', () => {
  const service = fresh()
  const reviewed = day(service).day
  service.investigate(admin,'PROVIDER-SUPPLEMENT',{kind:'note',...note})
  service.reviewDay(admin,reviewed,'submit',note)
  const filters = {...emptyFilters,from:reviewed,to:reviewed,method:'maya',account:'DEMO-MAYA-DESK v1',branch:'Unattributed',
    state:'Discrepancies Identified',register:'Under Investigation',discrepancy:discrepancyTypes[5]}
  const rows = filteredSlices(service.read(admin).days,filters)
  assert.equal(rows.length,1)
  const report = reconciliationReport(rows)
  assert.equal(report.rows.find(row => row.measure === 'Actual gross external receipts (PHP centavos)').value,1000)
  for (const format of ['csv','pdf','xlsx']) {
    const data = Buffer.from(reconciliationExport(report,format)).toString()
    assert.match(data,/Fictional electronic reconciliation preview/)
    assert.match(data,/Actual gross external receipts/)
    assert.match(data,/1000/)
    assert.doesNotMatch(data,/DEMO-EVIDENCE-PRIVATE|DEMO-STMT|PROVIDER-SUPPLEMENT|Fictional reconciliation evidence reviewed/)
  }
})
