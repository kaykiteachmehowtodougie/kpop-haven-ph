import { auditedPreview } from '../../admin/security-audit/events.ts'
import type { Viewer } from '../payment-preview/model.ts'
import {
  walletMoney, walletOwners, walletQuote,
  type Adjustment, type CheckoutRecord, type CreditSource, type PricedWalletQuote, type QuoteRequest, type WalletEntry, type WalletKind,
} from './model.ts'

const approvedRefunds: readonly CreditSource[] = [
  { id: 'DEMO-REFUND-APPROVED-A', order: 'DEMO-ORDER-REFUND-A', owner: walletOwners[0].id, amount: 57525, kind: 'refund' },
  { id: 'DEMO-REFUND-APPROVED-B', order: 'DEMO-ORDER-REFUND-B', owner: walletOwners[1].id, amount: 18075, kind: 'refund' },
]
type EntryDraft = Pick<WalletEntry, 'kind' | 'amount' | 'related' | 'reason' | 'evidence' | 'source' | 'sourceId' | 'consentAt'>
const changes: Record<WalletKind, readonly [wallet: number, reserved: number]> = {
  issuance: [1, 0], reservation: [0, 1], release: [0, -1], consumption: [-1, -1], restoration: [1, 0],
  'corrective-credit': [1, 0], 'corrective-debit': [-1, 0],
}
type Checkout = { owner: string; id: string; quote: PricedWalletQuote; key: string }
const checkoutStates = { reservation: 'reserved', release: 'released', consumption: 'consumed', restoration: 'restored' } as const
const isCheckoutEntry = (kind: WalletKind): kind is keyof typeof checkoutStates => Object.hasOwn(checkoutStates, kind)

export function createWalletPreview(now = () => new Date()) {
  const entries = new Map<string, WalletEntry[]>()
  const checkouts = new Map<string, Checkout>()
  const consents = new Map<string, string>()
  const posted = new Set<string>()
  let number = 0
  let checkoutNumber = 0

  function requireAdmin(viewer: Viewer) {
    if (viewer.role !== 'admin') throw new Error('This action requires the Administrator wallet preview.')
  }
  function requireOwner(viewer: Viewer, owner: string) {
    if (viewer.role !== 'customer' || viewer.id !== owner || !walletOwners.some(row => row.id === owner)) {
      throw new Error('This fictional wallet is unavailable.')
    }
  }
  const history = (owner: string) => entries.get(owner) ?? []
  function balances(owner: string) {
    const last = history(owner).at(-1)
    const total = last?.running ?? 0
    const reserved = last?.runningReserved ?? 0
    return { total, reserved, available: total - reserved }
  }
  function append(owner: string, actor: string, draft: EntryDraft) {
    const previous = balances(owner)
    const amount = walletMoney(draft.amount)
    const [wallet, reserved] = changes[draft.kind]
    const running = previous.total + wallet * amount
    const runningReserved = previous.reserved + reserved * amount
    if (!Number.isSafeInteger(running) || !Number.isSafeInteger(runningReserved)
      || runningReserved < 0 || running < runningReserved) throw new Error('This action exceeds the available wallet credit or supported balance.')
    const row: WalletEntry = {
      ...draft, id: 'WALLET-' + ++number, at: now().toISOString(), actor,
      walletChange: wallet ? wallet * amount : 0, reservedChange: reserved ? reserved * amount : 0, running, runningReserved,
    }
    entries.set(owner, [...history(owner), row])
  }
  function issue(source: CreditSource, consentAt: string) {
    if (!walletOwners.some(row => row.id === source.owner)) throw new Error('This fictional wallet is unavailable.')
    if (posted.has(source.id)) throw new Error('Credit has already been issued for this resolution.')
    append(source.owner, 'Demo Administrator', {
      kind: 'issuance', amount: source.amount, related: source.order, source: source.kind, sourceId: source.id, consentAt,
    })
    posted.add(source.id)
  }
  function checkoutView(checkout: Checkout): CheckoutRecord {
    const last = history(checkout.owner).filter(row => row.related === checkout.id && isCheckoutEntry(row.kind)).at(-1)
    if (!last || !isCheckoutEntry(last.kind)) throw new Error('This fictional checkout has no reservation history.')
    return { id: checkout.id, state: checkoutStates[last.kind], quote: { ...checkout.quote } }
  }
  function checkoutFor(id: string) {
    const row = checkouts.get(id)
    if (!row) throw new Error('This fictional checkout is unavailable.')
    return row
  }
  function reservePriced(viewer: Viewer, key: string, priced: PricedWalletQuote | (() => PricedWalletQuote)) {
    const owner = viewer.role === 'customer' ? viewer.id : ''
    requireOwner(viewer, owner)
    if (!/^[A-Za-z0-9-]{6,80}$/.test(key)) throw new Error('This checkout request is unavailable.')
    if ([...checkouts.values()].some(row => row.owner === owner && row.key === key)) {
      throw new Error('This checkout request already has a reservation history.')
    }
    const quote = typeof priced === 'function' ? priced() : priced
    if (!quote.wallet) throw new Error('Choose an amount of store credit to reserve.')
    if (![quote.wallet, quote.externalDue, quote.total].every(value => Number.isSafeInteger(value) && value >= 0)
      || quote.externalDue !== quote.total - quote.wallet || quote.total !== quote.merchandise - quote.discount + quote.shipping) {
      throw new Error('The reservation tender and accepted order total do not reconcile.')
    }
    const id = 'DEMO-WALLET-ORDER-' + ++checkoutNumber
    append(owner, 'Demo Customer', { kind: 'reservation', amount: quote.wallet, related: id })
    checkouts.set(id, { id, owner, quote: { ...quote }, key })
    return id
  }
  function dashboard(owner: string, admin: boolean) {
    return {
      balance: balances(owner),
      history: history(owner).map<WalletEntry>(row => {
        const { evidence, reason, ...details } = row
        return admin ? { ...details, evidence, reason } : details
      }),
      checkouts: [...checkouts.values()].filter(row => row.owner === owner).map(checkoutView),
      refunds: approvedRefunds.filter(row => row.owner === owner).map(row => ({
        ...row, consentAt: consents.get(row.id), issued: posted.has(row.id),
      })),
    }
  }

  // Starting balance is an earlier fictional approved refund with recorded consent.
  const seeded = { id: 'DEMO-REFUND-COMPLETED', order: 'DEMO-ORDER-COMPLETED', owner: walletOwners[0].id, amount: 150000, kind: 'refund' } as const
  issue(seeded, now().toISOString())

  const wallet = {
    customer(viewer: Viewer) {
      const owner = viewer.role === 'customer' ? viewer.id : ''
      requireOwner(viewer, owner)
      return dashboard(owner, false)
    },
    admin(viewer: Viewer, owner: string) {
      requireAdmin(viewer)
      if (!walletOwners.some(row => row.id === owner)) throw new Error('Choose a fictional customer.')
      return dashboard(owner, true)
    },
    ledgerEntries(viewer: Viewer) {
      requireAdmin(viewer)
      return structuredClone([...entries.values()].flat())
    },
    reconciliationEntries(viewer: Viewer) {
      requireAdmin(viewer)
      return [...entries.values()].flat().flatMap(row => {
        if (row.kind === 'reservation' || row.kind === 'release') return []
        return [{ id: row.id, at: row.at, kind: row.kind, amount: row.walletChange,
          order: row.related, branch: checkouts.get(row.related)?.quote.branch }]
      })
    },
    consentToRefundCredit(viewer: Viewer, id: string) {
      const source = approvedRefunds.find(row => row.id === id)
      requireOwner(viewer, source?.owner ?? '')
      if (!consents.has(id)) consents.set(id, now().toISOString())
    },
    issueRefundCredit(viewer: Viewer, id: string) {
      requireAdmin(viewer)
      const source = approvedRefunds.find(row => row.id === id)
      const consentAt = consents.get(id)
      if (!source || !consentAt) throw new Error('An approved refund and customer consent are required.')
      issue(source, consentAt)
    },
    adjust(viewer: Viewer, owner: string, input: Adjustment) {
      requireAdmin(viewer)
      if (!walletOwners.some(row => row.id === owner)) throw new Error('Choose a fictional customer.')
      if (!input.confirmed) throw new Error('Confirm this fictional adjustment.')
      const reason = input.reason.trim()
      const evidence = input.evidence.trim()
      if (!reason || reason.length > 300 || !/^DEMO-[A-Z0-9-]{3,50}$/.test(evidence)) {
        throw new Error('Enter a reason and a fictional evidence reference such as DEMO-ADJ-ABC.')
      }
      if (input.kind !== 'corrective-credit' && input.kind !== 'corrective-debit') throw new Error('Choose a corrective entry type.')
      if (history(owner).some(row => row.evidence === evidence)) throw new Error('This adjustment evidence is already recorded.')
      append(owner, 'Demo Administrator', { kind: input.kind, amount: input.amount, related: 'DEMO-ADJUSTMENT-' + (number + 1), reason, evidence })
    },
    quote(viewer: Viewer, input: QuoteRequest) {
      const owner = viewer.role === 'customer' ? viewer.id : ''
      requireOwner(viewer, owner)
      return walletQuote(input, balances(owner).available)
    },
    reserve(viewer: Viewer, key: string, input: QuoteRequest) {
      const owner = viewer.role === 'customer' ? viewer.id : ''
      return reservePriced(viewer, key, () => walletQuote(input, balances(owner).available))
    },
    release(viewer: Viewer, id: string, cause: 'cancelled' | 'checkout-failed') {
      const row = checkouts.get(id)
      if (!row || viewer.role !== 'customer' || viewer.id !== row.owner) throw new Error('This fictional checkout is unavailable.')
      if (checkoutView(row).state !== 'reserved') throw new Error('Only an open reservation can be released.')
      if (cause !== 'cancelled' && cause !== 'checkout-failed') throw new Error('Choose an eligible release reason.')
      append(row.owner, 'Demo Customer', { kind: 'release', amount: row.quote.wallet, related: id, reason: cause })
    },
    consume(viewer: Viewer, id: string, remainderConfirmed: boolean) {
      requireAdmin(viewer)
      const row = checkoutFor(id)
      if (checkoutView(row).state !== 'reserved') throw new Error('Only an open reservation can be consumed.')
      if (row.quote.externalDue && !remainderConfirmed) throw new Error('Confirm the fictional external portion before settling a mixed payment.')
      append(row.owner, 'Demo Administrator', { kind: 'consumption', amount: row.quote.wallet, related: id })
    },
    restore(viewer: Viewer, id: string, reason: string, eligibilityConfirmed: boolean) {
      requireAdmin(viewer)
      const row = checkoutFor(id)
      if (checkoutView(row).state !== 'consumed') throw new Error('Only eligible consumed credit can be restored once.')
      const note = reason.trim()
      if (!eligibilityConfirmed || !note || note.length > 300) throw new Error('Confirm cancellation eligibility and enter a restoration approval reason.')
      append(row.owner, 'Demo Administrator', { kind: 'restoration', amount: row.quote.wallet, related: id, reason: note })
    },
  }

  // The payment service calls this only after an owner-requested excess credit is approved.
  const postApprovedExcess = (source: Omit<CreditSource, 'kind'>, consentAt: string) => issue({ ...source, kind: 'overpayment' }, consentAt)
  return { wallet, postApprovedExcess, reservePriced }
}

export type WalletDashboard = ReturnType<ReturnType<typeof createWalletPreview>['wallet']['admin']>
const fixtureWallet = createWalletPreview()
export const postApprovedExcess = fixtureWallet.postApprovedExcess
export const walletPreview = auditedPreview(fixtureWallet.wallet, { issueRefundCredit: 'Store credit adjustment', adjust: 'Store credit adjustment', restore: 'Store credit adjustment' })
