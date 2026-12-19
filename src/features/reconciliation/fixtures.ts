import { accountKey, discrepancyTypes, dimensions, type Account, type Discrepancy, type FinanceFacts, type Match, type Provider, type Verified } from './model.ts'
import { manilaDay, manilaStart } from '../support/calendar.ts'

export function reconciliationFixtures(now: Date) {
  const day = (offset: number) => new Date(manilaStart(manilaDay(now))!.getTime() + offset * 86_400_000 + 36_000_000).toISOString()
  const clean = day(-2), review = day(-1)
  const accounts: Account[] = [
    {method:'gcash',code:'DEMO-GCASH-DESK',version:1}, {method:'maya',code:'DEMO-MAYA-DESK',version:1},
    {method:'bank_transfer',code:'DEMO-BANK-DESK',version:1}, {method:'gcash',code:'DEMO-ARCHIVE-DESK',version:2},
  ]
  const rails = accounts.map(row => accountKey(row.code, row.version))
  const verified = (id: string, reference: string, amount: number, rail: number, branch: Verified['branch'], at = review,
    applied = amount, partial = false): Verified => ({
    id, reference, method: accounts[rail].method, account: rails[rail], amount, at, order: 'REC-ORDER-' + id, branch,
    applied, partial, excess: amount - applied, openExcess: amount - applied,
  })
  const receipts = [
    verified('CLEAN','DEMO-CLEAN',30001,0,'Silay',clean),
    verified('PARTIAL','DEMO-PARTIAL',20010,1,'Talisay',review,20010,true),
    verified('MISSING','DEMO-MISSING',40005,2,'Bacolod'),
    verified('CENT','DEMO-CENT',7500,0,'Silay'),
    verified('WRONG','DEMO-WRONG',800,0,'Talisay'),
    verified('EXCESS','DEMO-EXCESS',1600,2,'Bacolod',review,1400),
  ]
  const facts: FinanceFacts = {
    accounts, receipts, wallet: [],
    orders: receipts.map(row => ({ id: row.order, branch: row.branch, at: row.at, outstanding: row.partial ? 1000 : 0, verified: row.amount })),
    refunds: [
      { id:'REF-CLEAN',order:receipts[0].order,method:'gcash',account:rails[0],amount:100,at:clean,branch:'Silay' },
      { id:'REF-MISSING',order:receipts[1].order,method:'maya',account:rails[1],amount:101,at:review,branch:'Talisay' },
    ],
  }
  const manual = (id: string, amount: number, rail: number, at = review, order = '', reference = 'DEMO-' + id): Provider => ({
    id: 'PROVIDER-' + id, kind:'receipt', method:accounts[rail].method, account:rails[rail], reference, amount, at, order,
    evidence:'DEMO-STMT-' + id, notes:'Fictional statement row.', refund:'', actor:'Demo Administrator', recordedAt:now.toISOString(),
  })
  const providers = [
    manual('CLEAN',30001,0,clean,receipts[0].order), manual('PARTIAL',20010,1,review,receipts[1].order),
    manual('CENT',7499,0,review,receipts[3].order), manual('WRONG',800,3,review,receipts[4].order),
    manual('EXCESS',1600,2,review,receipts[5].order), manual('SUPPLEMENT',1000,1,review,receipts[1].order),
    manual('UNKNOWN',500,2),
    {...manual('REFUND',100,0,clean,receipts[0].order),kind:'refund' as const,refund:'REF-CLEAN'},
  ]
  const matches = new Map<string, Match>()
  for (const row of [receipts[0],receipts[1],receipts[5]]) {
    matches.set('PROVIDER-' + row.id, { order:row.order, branch:row.branch, target:row.id, partial:row.partial })
  }
  const issues: Discrepancy[] = [{
    ...dimensions({ at:review, method:'wallet', account:'Wallet ledger' }, 'Unattributed'), id:'CASE-WALLET-CLASS',
    type:discrepancyTypes[8], detail:'A fictional wallet tender was flagged during statement preparation and excluded from external cash.', processOnly:true,
  }]
  return { facts, providers, matches, issues, cleanDay:manilaDay(clean), reviewDay:manilaDay(review) }
}
