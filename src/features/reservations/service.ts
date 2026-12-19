import { auditedPreview } from '../../admin/security-audit/events.ts'
import type { Branch } from '../../admin/model.ts'
import { activeDeliveryVersion, deliveryPreview } from '../delivery/service.ts'
import { manilaDeliveryDay } from '../delivery/pricing.ts'
import { additionalPaymentPeriodMs, type DiscrepancyAction } from '../payment-preview/discrepancy.ts'
import { isMethod, type ProofForm, type Viewer } from '../payment-preview/model.ts'
import { createPaymentPreview, paymentAdmin, type ReviewAction } from '../payment-preview/service.ts'
import { createWalletPreview } from '../wallet-preview/service.ts'
import { walletOwners } from '../wallet-preview/model.ts'
import { priceReservation, stockFixtures, stockKey, type Movement, type Quote, type Request, type ReservationState } from './model.ts'
import { branchPolicies, planAllocation, type Allocation, type BranchPolicies, type FulfillmentPlan } from './allocation.ts'
import { exactManifest, inspectReceipt, outstanding, transferRequests, units, type Audit, type Intake, type Transfer } from './transfers.ts'
import type { Line } from './model.ts'

type Proposal = { plan: FulfillmentPlan; reason: string; consented: boolean }
type Order = { id: string; owner: string; request: Request; quote: Quote; placedAt: string; deadline?: string;
  state: ReservationState; wallet?: string; cancellationRequested: boolean; plan: FulfillmentPlan; planVersion: number;
  preparation?: 'preparing' | 'ready'; proposal?: Proposal; audit: Audit[]; planHistory: FulfillmentPlan[];
  handoff?: { reference: string; kind: 'pickup' | 'delivery'; branch: Branch; at: string };
  notifications: { at: string; message: string }[] }
const active = (state: ReservationState) => state === 'temporary' || state === 'confirmed'
const owns = (viewer: Viewer, order: Order) => viewer.role === 'customer' && viewer.id === order.owner
const canRead = (viewer: Viewer, order: Order) => owns(viewer, order) || viewer.role === 'admin' || viewer.role === 'staff' && viewer.branch === order.plan.destination
const customer = (id: string): Viewer => ({ role: 'customer', id })
const requireAdmin = (viewer: Viewer) => { if (viewer.role !== 'admin') throw new Error('Administrator access required.') }
const actor = (viewer: Viewer) => viewer.role === 'staff' ? `${viewer.branch} Staff preview` : viewer.role === 'admin' ? 'Administrator preview' : 'Customer preview'
const validEvidence = (value: string) => !value || /^DEMO-[A-Z0-9-]{3,42}$/.test(value)

export function createReservationPreview({ now = () => new Date(), versions = deliveryPreview.getVersions,
  policies = branchPolicies }: { now?: () => Date; versions?: typeof deliveryPreview.getVersions; policies?: BranchPolicies } = {}) {
  let offset = 0
  let revision = 0
  const pickupCollections = new Map<string, { reference: string; order: string; amount: number; at: string }>()
  const clock = () => new Date(now().getTime() + offset)
  const orders = new Map<string, Order>()
  const submissions = new Map<string, { fingerprint: string; id: string }>()
  const movements: Movement[] = []
  const transfers = new Map<string, Transfer>()
  const returnPosts = new Map<string, string>()
  const listeners = new Set<() => void>()
  const notify = () => { revision++; for (const listener of listeners) listener() }
  const { wallet, reservePriced, postApprovedExcess } = createWalletPreview(clock)
  const payments: ReturnType<typeof createPaymentPreview> = createPaymentPreview(clock, async () => {}, postApprovedExcess, {
    orders: () => [...orders.values()].filter(row => isMethod(row.request.method)).map(row => ({
      id: row.id, owner: row.owner, expected: row.quote.externalDue, branch: row.plan.destination,
      placedAt: new Date(Math.floor(Date.parse(row.placedAt) / 60_000) * 60_000).toISOString(),
    })),
    isOpen: (id) => orders.get(id)?.state === 'temporary',
    canSubmit: (id, at): boolean => {
      const order = orders.get(id)
      if (order?.state !== 'temporary') return false
      const evidence = payments.reservationPayment(paymentAdmin, id)
      return !evidence?.pending && !evidence?.referred && Boolean(evidence?.payment.verified || at.getTime() < Date.parse(order.deadline ?? ''))
    },
  })

  const facts = (order: Order) => payments.reservationPayment(paymentAdmin, order.id)
  const getOrder = (viewer: Viewer, id: string) => {
    const order = orders.get(id)
    if (!order || !canRead(viewer, order)) throw new Error('Reservation unavailable.')
    return order
  }

  const related = (order: Order) => [...transfers.values()].filter(row => row.order === order.id && row.state !== 'superseded')
  const record = (viewer: Viewer, event: string, reason: string): Audit => ({ event, reason, actor: actor(viewer), at: clock().toISOString() })
  function announce(order: Order, message: string) {
    if (order.request.consolidate) order.notifications.push({ at: clock().toISOString(), message })
  }

  function holds(order: Order): readonly Allocation[] {
    if (!active(order.state)) return []
    return order.plan.allocations.flatMap(allocation => {
      const transfer = related(order).find(row => row.source === allocation.branch && row.dispatched)
      if (!transfer) return [allocation]
      const line = transfer.lines.find(row => row.productId === allocation.productId && row.variantId === allocation.variantId)
      return line?.accepted ? [{ ...allocation, branch: transfer.destination, quantity: line.accepted }] : []
    })
  }

  function balance(row: typeof stockFixtures[number]) {
    const totals = { temporary: 0, confirmed: 0, released: 0, consumed: 0, expired: 0 }
    const key = stockKey(row.branch, row)
    for (const order of orders.values()) {
      if (!active(order.state)) continue
      const stage = order.state === 'temporary' ? 'temporary' : 'confirmed'
      for (const line of holds(order)) if (key === stockKey(line.branch, line)) totals[stage] += line.quantity
    }
    let onHand = row.onHand
    for (const movement of movements) {
      if (key !== stockKey(movement.branch, { productId: movement.product, variantId: movement.variant })) continue
      onHand += movement.onHandDelta
      const state = movement.state
      if (state === 'released' || state === 'consumed' || state === 'expired') totals[state] += movement.quantity
    }
    const reserved = totals.temporary + totals.confirmed
    return { ...row, ...totals, onHand, reserved, available: onHand - reserved }
  }

  function available(branch: Branch, line: Line, own?: Order) {
    const key = stockKey(branch, line)
    const fixture = stockFixtures.find(row => stockKey(row.branch, row) === key)
    if (!fixture) return 0
    const ownUnits = own ? units(holds(own).filter(row => stockKey(row.branch, row) === key)) : 0
    return balance(fixture).available + ownUnits
  }

  function review(request: Request) {
    const quote = priceReservation(request, activeDeliveryVersion(versions(), manilaDeliveryDay(clock())))
    const availability = request.lines.map(line => {
      const row = stockFixtures.find(fixture => stockKey(fixture.branch, fixture) === stockKey(request.branch, line))!
      const available = balance(row).available
      return { ...line, label: `${row.name} · ${row.variant}`, available }
    })
    const selection = request.consolidate ? planAllocation(request.lines, available, {
      kind: request.fulfillment.kind, policies, destination: request.fulfillment.kind === 'pickup' ? request.branch : undefined,
      postal: request.fulfillment.kind === 'delivery' ? request.fulfillment.postal : undefined,
    }) : undefined
    const plan = selection ? selection.plan : { destination: request.branch, transferRequests: 0, transferredUnits: 0,
      allocations: request.lines.map(line => ({ ...line, branch: request.branch })) }
    const reviewedStock = request.consolidate ? stockFixtures.filter(row => request.lines.some(line =>
      line.productId === row.productId && line.variantId === row.variantId)).map(row => balance(row).available)
      : availability.map(row => row.available)
    const key = JSON.stringify([request, quote, reviewedStock, plan])
    return { quote, availability, key, plan, alternatives: selection?.alternatives ?? [] }
  }

  function post(order: Order, line: Allocation, state: Movement['state'], viewer: Viewer, reason: string,
    onHandDelta: number, reservedDelta: number, transfer?: string) {
    movements.push({ order: order.id, branch: line.branch, product: line.productId, variant: line.variantId,
      quantity: line.quantity, state, ...record(viewer, state, reason), onHandDelta, reservedDelta, transfer })
  }

  function move(order: Order, state: ReservationState, viewer: Viewer, reason: string) {
    const previous = order.state
    const lines = holds(order)
    for (const line of lines) post(order, line, state, viewer, reason, state === 'consumed' ? -line.quantity : 0,
      state === 'temporary' ? line.quantity : active(previous) && !active(state) ? -line.quantity : 0)
    order.state = state
    order.audit.push(record(viewer, state, reason))
  }

  function generateTransfers(order: Order, viewer: Viewer) {
    for (const transfer of transferRequests(order.id, order.plan, order.planVersion,
      record(viewer, 'requested', 'Order requires consolidation at the fulfillment branch'))) {
      if (!transfers.has(transfer.id)) transfers.set(transfer.id, transfer)
    }
  }

  function requireTransfer(viewer: Viewer, id: string, direction: 'source' | 'destination' | 'review') {
    const transfer = transfers.get(id)
    if (!transfer || viewer.role === 'customer' || viewer.role === 'staff' && (direction === 'review' || viewer.branch !== transfer[direction])) {
      throw new Error('Transfer action is unavailable for this branch or role.')
    }
    return transfer
  }

  function ready(order: Order) {
    const held = holds(order)
    return order.state === 'confirmed' && !order.cancellationRequested && order.request.lines.every(line =>
      units(held.filter(row => row.branch === order.plan.destination && row.variantId === line.variantId && row.productId === line.productId)) === line.quantity)
  }

  function requireOverride(order: Order) {
    if (!order.request.consolidate || !active(order.state) || order.preparation || order.cancellationRequested ||
      related(order).some(row => row.dispatched || row.state === 'approved')) {
      throw new Error('Plan changes require an active consolidation before preparation and before any approval or dispatch.')
    }
  }

  function alternativePlan(order: Order, destination: Branch) {
    const rejected = related(order).filter(row => row.state === 'rejected').map(row => row.source)
    const next = planAllocation(order.request.lines, (branch, line) => branch !== destination && rejected.includes(branch) ? 0 : available(branch, line, order), {
      kind: order.request.fulfillment.kind, policies, destination,
    }).plan
    if (!next) throw new Error('Insufficient eligible replacement inventory. The current allocation remains protected for review.')
    return next
  }

  function view(order: Order, viewer: Viewer) {
    const payment = payments.reservationPayment(viewer, order.id)
    const deadline = payment?.payment.deadline ?? order.deadline
    const status = order.state !== 'temporary' ? order.state : payment?.pending ? 'Pending verification protection'
      : payment?.payment.status === 'expired' ? 'Expired partial payment · Administrator review'
      : payment?.payment.verified && payment.payment.outstanding ? 'Verified partial payment protection'
      : payment?.payment.excess && !payment.payment.clearanceEligible ? 'Unresolved overpayment protection'
      : deadline && Date.parse(deadline) <= clock().getTime() ? 'Unpaid deadline reached'
      : deadline && Date.parse(deadline) - clock().getTime() <= 3_600_000 ? 'Approaching expiry' : 'temporary'
    const { plan, planHistory, proposal, audit, ...publicOrder } = order
    const orderTransfers = related(order)
    const current = order.state === 'consumed' ? 'Handed over to the customer'
      : order.state === 'released' || order.state === 'expired' ? 'Reservation closed'
      : order.cancellationRequested ? 'Order under review'
      : order.preparation === 'ready' ? (order.request.fulfillment.kind === 'pickup' ? 'Ready for pickup' : 'Ready for delivery')
      : order.preparation === 'preparing' ? 'Order preparation in progress'
      : orderTransfers.some(row => row.dispatched) ? 'Internal stock consolidation in progress'
      : orderTransfers.length ? 'Additional preparation required'
      : order.state === 'confirmed' ? 'Order confirmed' : 'Order placed · Awaiting confirmation'
    const consolidation = order.request.consolidate ? { current,
      ...(viewer.role === 'customer' ? {} : { plan, planHistory, audit, ready: ready(order),
        here: units(holds(order).filter(row => row.branch === plan.destination)),
        transferStates: orderTransfers.map(row => ({ id: row.id, state: row.state, source: row.source, lines: row.lines })) }),
      ...(proposal ? { proposal: viewer.role === 'customer' ? { destination: proposal.plan.destination, consented: proposal.consented }
        : { destination: proposal.plan.destination, consented: proposal.consented, reason: proposal.reason } } : {}),
    } : undefined
    return { ...structuredClone(publicOrder), request: { ...structuredClone(order.request), branch: plan.destination },
      consolidation: structuredClone(consolidation), deadline, status, payment: payment?.payment, pending: payment?.pending ?? false,
      referred: payment?.referred ?? false,
      ...(viewer.role === 'admin' && payment?.pendingProof ? { pendingProof: payment.pendingProof } : {}) }
  }

  return {
    clock, review,
    ledgerFacts(viewer: Viewer) {
      requireAdmin(viewer)
      const finance = payments.reconciliationFacts(viewer)
      return { ...finance, orders: finance.orders.filter(row => active(orders.get(row.id)?.state ?? 'expired')),
        cashDue: [...orders.values()].filter(row => (active(row.state) || row.state === 'consumed') &&
          (row.request.method === 'cod' || row.request.method === 'cash_pickup')).map(row => ({
          order: row.id, at: row.placedAt, amount: row.quote.externalDue, method: row.request.method,
        })), discrepancies: payments.ledgerDiscrepancies(viewer),
        wallet: wallet.ledgerEntries(viewer), pickups: structuredClone([...pickupCollections.values()]) }
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    revision: () => revision,
    list: (viewer: Viewer) => [...orders.values()].filter(order => canRead(viewer, order)).map(order => view(order, viewer)),
    stock(viewer: Viewer, branch?: Branch) {
      if (viewer.role === 'customer') return []
      return stockFixtures.filter(row => (!branch || row.branch === branch) && (viewer.role === 'admin' || row.branch === viewer.branch)).map(balance)
    },
    history(viewer: Viewer) {
      return movements.filter(row => viewer.role === 'staff' ? row.branch === viewer.branch
        : viewer.role === 'admin' || canRead(viewer, orders.get(row.order)!) && !orders.get(row.order)!.request.consolidate)
        .map(row => viewer.role === 'customer' ? { ...row, actor: '', reason: '' } : { ...row })
    },
    transfers(viewer: Viewer) {
      return [...transfers.values()].filter(row => viewer.role === 'admin' || viewer.role === 'staff' &&
        (row.source === viewer.branch || row.destination === viewer.branch)).map(row => structuredClone(row))
    },
    conservation(viewer: Viewer) {
      requireAdmin(viewer)
      return stockFixtures.filter(row => row.branch === 'Bacolod').map(variant => {
        const matching = (line: Pick<Line, 'productId' | 'variantId'>) => line.productId === variant.productId && line.variantId === variant.variantId
        const stock = stockFixtures.filter(matching)
        const routed = [...transfers.values()].filter(row => row.dispatched).flatMap(row => row.lines.filter(matching))
        const starting = stock.reduce((sum, row) => sum + row.onHand, 0)
        const projected = stock.map(balance)
        const onHand = projected.reduce((sum, row) => sum + row.onHand, 0)
        const reserved = projected.reduce((sum, row) => sum + row.reserved, 0)
        const restored = movements.filter(row => row.state === 'return restocked' && row.product === variant.productId && row.variant === variant.variantId)
          .reduce((sum, row) => sum + row.quantity, 0)
        const fulfilled = projected.reduce((sum, row) => sum + row.consumed, 0) - restored
        const transit = routed.reduce((sum, row) => sum + outstanding(row), 0)
        const damaged = routed.reduce((sum, row) => sum + row.damaged, 0)
        const rejected = routed.reduce((sum, row) => sum + row.rejected, 0)
        const missing = routed.reduce((sum, row) => sum + row.missing, 0)
        return { variant: variant.variantId, product: variant.productId, starting, onHand, available: onHand - reserved,
          reserved, transit, damaged, rejected, missing, fulfilled, difference: starting - onHand - transit - damaged - rejected - missing - fulfilled }
      })
    },
    deliveryHandoffs(viewer: Viewer) {
      return [...orders.values()].filter(order => canRead(viewer, order) && order.handoff?.kind === 'delivery' && order.quote.delivery).map(order => ({
        order: order.id, shipment: order.handoff!.reference, owner: order.owner, branch: order.plan.destination,
        lines: structuredClone(order.request.lines), quote: structuredClone(order.quote.delivery!), tracking: `DEMO-${order.handoff!.reference}`,
        dispatchedAt: order.handoff!.at, cod: order.request.method === 'cod', electronic: facts(order)?.payment.applied ?? 0,
        wallet: order.request.credit, protectedPayment: false, integrated: true,
      }))
    },
    restoreDelivery(viewer: Viewer, id: string, reference: string, lines: readonly Line[]) {
      requireAdmin(viewer)
      const order = getOrder(viewer, id)
      if (order.handoff?.kind !== 'delivery' || order.state !== 'consumed') throw new Error('A dispatched delivery is required for an approved corrective stock movement.')
      const key = `${id}/${reference}`
      const payload = JSON.stringify(lines)
      if (returnPosts.has(key)) {
        if (returnPosts.get(key) !== payload) throw new Error('Return reference already restored with different quantities.')
        return
      }
      if (!reference.startsWith('DEMO-RETURN-') || !lines.length || new Set(lines.map(line => stockKey(order.plan.destination, line))).size !== lines.length || lines.some(line => {
        const same = (row: Line) => row.productId === line.productId && row.variantId === line.variantId
        const previous = movements.filter(row => row.order === id && row.state === 'return restocked' && row.product === line.productId && row.variant === line.variantId)
          .reduce((sum, row) => sum + row.quantity, 0)
        return !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || previous + line.quantity > (order.request.lines.find(same)?.quantity ?? 0)
      })) throw new Error('Approved return units must fit the original dispatched variants.')
      for (const line of lines) post(order, { ...line, branch: order.plan.destination }, 'return restocked', viewer,
        'Administrator approved inspected return to fulfillment branch', line.quantity, 0, reference)
      returnPosts.set(key, payload)
      notify()
    },
    walletBalance: (viewer: Viewer) => wallet.customer(viewer).balance,
    place(viewer: Viewer, key: string, request: Request, reviewed: string, simulateFailure = false) {
      if (viewer.role !== 'customer' || !walletOwners.some(owner => owner.id === viewer.id) || !/^[A-Za-z0-9-]{6,80}$/.test(key)) throw new Error('Fictional customer checkout required.')
      const fingerprint = JSON.stringify(request)
      const existing = submissions.get(`${viewer.id}/${key}`)
      if (existing) {
        if (existing.fingerprint !== fingerprint) throw new Error('This checkout request was already used with different details.')
        return existing.id
      }
      const current = review(request)
      const shortage = request.consolidate ? undefined : current.availability.find(line => line.available < line.quantity)
      if (shortage) throw new Error(`${request.branch} shortage for ${shortage.label}. ${shortage.available} units available. Change the cart or choose another branch explicitly.`)
      if (!current.plan) throw new Error('Insufficient eligible stock for this consolidation. Review alternatives before placement.')
      if (current.key !== reviewed) throw new Error('Availability, cart or pricing changed. Review the current quote before placement.')
      const at = clock()
      const id = `RES-DEMO-${orders.size + 1}`
      const order: Order = { id, owner: viewer.id, request: structuredClone(request), quote: current.quote, placedAt: at.toISOString(),
        deadline: isMethod(request.method) ? new Date(at.getTime() + additionalPaymentPeriodMs).toISOString() : undefined,
        state: 'temporary', cancellationRequested: false, plan: current.plan, planVersion: 1, audit: [], planHistory: [current.plan], notifications: [] }
      if (request.credit) order.wallet = reservePriced(viewer, key, {
        branch: current.plan.destination, fulfillment: request.fulfillment.kind, voucher: request.voucher, merchandise: current.quote.subtotal,
        discount: current.quote.discount, shipping: current.quote.shipping, total: current.quote.total, wallet: request.credit, externalDue: current.quote.externalDue,
      })
      if (simulateFailure) {
        if (order.wallet) wallet.release(viewer, order.wallet, 'checkout-failed')
        notify()
        throw new Error('Simulated checkout failed. No stock remains held and any wallet hold was released.')
      }
      orders.set(id, order)
      submissions.set(`${viewer.id}/${key}`, { fingerprint, id })
      move(order, 'temporary', viewer, 'Fictional order placed')
      announce(order, 'Order placed. We will start preparation after confirmation.')
      notify()
      return id
    },
    async submit(viewer: Viewer, id: string, draft: ProofForm) {
      const order = getOrder(viewer, id)
      if (!owns(viewer, order) || draft.method !== order.request.method) throw new Error('Use the electronic method selected for this order.')
      await payments.submit(viewer, id, draft)
      notify()
    },
    async decide(viewer: Viewer, id: string, proofId: string, action: ReviewAction) {
      requireAdmin(viewer)
      if (getOrder(viewer, id).state !== 'temporary') throw new Error('Review requires an open temporary reservation.')
      await payments.decide(viewer, id, proofId, action)
      notify()
    },
    async discrepancy(viewer: Viewer, id: string, action: DiscrepancyAction) {
      if (getOrder(viewer, id).state !== 'temporary') throw new Error('This reservation is closed to discrepancy changes.')
      await payments.manageDiscrepancy(viewer, id, action)
      notify()
    },
    confirm(viewer: Viewer, id: string) {
      requireAdmin(viewer)
      const order = getOrder(viewer, id)
      if (order.state === 'confirmed') return
      if (order.state !== 'temporary' || order.cancellationRequested) throw new Error('Confirmation requires a temporary reservation with no open cancellation request.')
      const payment = facts(order)
      if (isMethod(order.request.method) && (!payment?.payment.clearanceEligible || payment.pending || payment.referred)) {
        throw new Error('Verified settlement and clearance of any payment discrepancy are required.')
      }
      if (order.wallet) wallet.consume(viewer, order.wallet, true)
      move(order, 'confirmed', viewer, isMethod(order.request.method) ? 'Verified settlement' : order.request.method === 'wallet' ? 'Full wallet settlement' : 'Eligible cash arrangement accepted')
      announce(order, 'Order confirmed.')
      generateTransfers(order, viewer)
      if (order.plan.transferRequests) announce(order, 'Your order needs some additional preparation before it can be handed over.')
      notify()
    },
    requestCancellation(viewer: Viewer, id: string) {
      const order = getOrder(viewer, id)
      if (!owns(viewer, order)) throw new Error('Customer ownership required.')
      if (order.state === 'released' || order.cancellationRequested && active(order.state)) return
      if (!active(order.state)) throw new Error('Only an active reservation can be cancelled.')
      const payment = facts(order)
      if (order.state === 'temporary' && !payment?.pending && !payment?.payment.verified) {
        if (order.wallet) wallet.release(viewer, order.wallet, 'cancelled')
        move(order, 'released', viewer, 'Eligible unpaid customer cancellation')
      } else {
        order.cancellationRequested = true
        order.audit.push(record(viewer, 'cancellation requested', 'Customer requested cancellation review'))
        announce(order, 'Your cancellation request is under review.')
      }
      notify()
    },
    approveCancellation(viewer: Viewer, id: string, reason: string) {
      requireAdmin(viewer)
      const order = getOrder(viewer, id)
      if (order.state === 'released') return
      const payment = facts(order)
      if (!active(order.state) || !order.cancellationRequested || !reason.trim() || payment?.pending ||
        order.state === 'temporary' && payment?.payment.verified && !payment.payment.clearanceEligible && !payment.referred) {
        throw new Error('Cancellation requires a request, an approval reason and a cleared or referred payment case.')
      }
      if (related(order).some(row => row.dispatched)) throw new Error('Stock has moved or been inspected. Administrator and Finance review must resolve routing and custody before release.')
      if (order.state === 'temporary' && order.wallet) wallet.release(customer(order.owner), order.wallet, 'cancelled')
      for (const transfer of related(order)) {
        transfer.state = 'cancelled'
        transfer.events.push(record(viewer, 'cancelled', reason.trim()))
      }
      move(order, 'released', viewer, reason.trim())
      announce(order, 'Your order reservation was cancelled.')
      notify()
    },
    consume(viewer: Viewer, id: string, branch: Branch, cashCollected = false, pickupVerified = false) {
      const order = getOrder(viewer, id)
      if (viewer.role === 'customer' || branch !== order.plan.destination) throw new Error('Authorized fulfillment at the allocation branch is required.')
      if (order.state === 'consumed') return
      if (order.state !== 'confirmed' || order.cancellationRequested || (isMethod(order.request.method) && !facts(order)?.payment.clearanceEligible)) {
        throw new Error('Fulfillment requires a confirmed reservation without a payment discrepancy or cancellation hold.')
      }
      if (order.request.consolidate && (!ready(order) || order.preparation !== 'ready')) {
        throw new Error('Complete consolidation and preparation at the fulfillment branch before customer handoff.')
      }
      if (order.request.consolidate && order.request.fulfillment.kind === 'pickup' && !pickupVerified) {
        throw new Error('Attest the fictional customer pickup reference and identity check before release.')
      }
      if (order.request.method === 'cash_pickup' && !cashCollected) throw new Error('Confirm fictional cash collection before completing pickup.')
      move(order, 'consumed', viewer, order.request.fulfillment.kind === 'pickup' ? 'Fictional pickup completed' : 'Fictional delivery dispatched')
      if (order.request.consolidate || order.request.fulfillment.kind === 'delivery') order.handoff = { reference: `${order.id}-HANDOFF`, kind: order.request.fulfillment.kind,
        branch: order.plan.destination, at: clock().toISOString() }
      if (order.request.method === 'cash_pickup') pickupCollections.set(order.id, {
        reference: `${order.id}-PICKUP-CASH`, order: order.id, amount: order.quote.externalDue, at: clock().toISOString(),
      })
      announce(order, order.request.fulfillment.kind === 'pickup' ? 'Your order has been picked up.' : 'Your order has been handed over for delivery.')
      notify()
    },
    decideTransfer(viewer: Viewer, id: string, approved: boolean, reason: string) {
      requireAdmin(viewer)
      const transfer = requireTransfer(viewer, id, 'review')
      const state = approved ? 'approved' : 'rejected'
      if (transfer.state === state) return
      const order = orders.get(transfer.order)!
      if (transfer.state !== 'requested' || order.state !== 'confirmed' || order.cancellationRequested || !reason.trim()) {
        throw new Error('Review requires an active requested transfer and a recorded reason.')
      }
      const source = policies[transfer.source], destination = policies[transfer.destination]
      if (approved && (!source.active || !source.outbound || !destination.active || !destination.inbound)) {
        throw new Error('Branch restrictions prevent this transfer.')
      }
      transfer.state = state
      transfer.events.push(record(viewer, state, reason.trim()))
      if (!approved) announce(order, 'Your order needs additional review before preparation can continue.')
      notify()
    },
    dispatchTransfer(viewer: Viewer, id: string, manifest: readonly Line[], evidence = '') {
      const transfer = requireTransfer(viewer, id, 'source')
      if (viewer.role !== 'staff') throw new Error('Use the assigned source-branch Staff preview to dispatch.')
      if (!exactManifest(transfer, manifest) || !validEvidence(evidence)) throw new Error('Verify every product, variant and quantity and use a fictional evidence reference.')
      if (transfer.dispatched) return
      const order = orders.get(transfer.order)!
      if (transfer.state !== 'approved' || order.state !== 'confirmed' || order.cancellationRequested ||
        !policies[transfer.source].active || !policies[transfer.source].outbound ||
        !policies[transfer.destination].active || !policies[transfer.destination].inbound || transfer.lines.some(line =>
          !holds(order).some(row => row.branch === transfer.source && stockKey(row.branch, row) === stockKey(transfer.source, line) && row.quantity === line.quantity))) {
        throw new Error('Dispatch requires an approved transfer and intact confirmed source allocations.')
      }
      transfer.dispatched = true
      transfer.state = 'in transit'
      transfer.events.push(record(viewer, 'dispatched', evidence || 'Verified complete manifest'))
      for (const line of transfer.lines) post(order, { ...line, branch: transfer.source }, 'transfer dispatched', viewer,
        'Order-linked inventory moved into transit', -line.quantity, -line.quantity, transfer.id)
      if (!order.notifications.some(row => row.message === 'Your order is being consolidated.')) announce(order, 'Your order is being consolidated.')
      notify()
    },
    receiveTransfer(viewer: Viewer, id: string, key: string, lines: readonly Intake[], notes: string, evidence = '') {
      const transfer = requireTransfer(viewer, id, 'destination')
      if (viewer.role !== 'staff') throw new Error('Use the assigned destination-branch Staff preview to receive.')
      const fingerprint = JSON.stringify([lines, notes, evidence])
      const previous = transfer.receipts.find(row => row.key === key)
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new Error('This receiving request was used with different information.')
        return
      }
      if (!/^[\w-]{6,80}$/.test(key) || !transfer.dispatched || !notes.trim() || !validEvidence(evidence) ||
        (transfer.state !== 'in transit' && transfer.state !== 'partially received')) throw new Error('Receiving requires open dispatched units and inspection notes.')
      const next = inspectReceipt(transfer, lines)
      const order = orders.get(transfer.order)!
      const event = record(viewer, 'inspected receipt', notes.trim())
      transfer.lines = next
      transfer.events.push(event)
      transfer.receipts.push({ key, fingerprint, lines: structuredClone([...lines]), event, evidence })
      transfer.state = next.some(line => outstanding(line)) ? 'partially received'
        : next.some(line => line.missing || line.damaged || line.rejected) ? 'exception' : 'received'
      for (const row of lines.filter(line => line.accepted)) post(order, { ...row, quantity: row.accepted, branch: transfer.destination },
        'transfer received', viewer, 'Accepted units held for this order at the destination', row.accepted, row.accepted, transfer.id)
      notify()
    },
    reviewException(viewer: Viewer, id: string, note: string) {
      requireAdmin(viewer)
      const order = getOrder(viewer, id)
      if (!note.trim() || !active(order.state) || !(order.cancellationRequested || related(order).some(row => row.state === 'rejected' ||
        row.lines.some(line => line.missing || line.damaged || line.rejected)))) throw new Error('An open exception and a review note are required.')
      order.audit.push(record(viewer, 'exception referred for Administrator and Finance review', note.trim()))
      notify()
    },
    proposePlan(viewer: Viewer, id: string, destination: Branch, reason: string) {
      requireAdmin(viewer)
      const order = getOrder(viewer, id)
      requireOverride(order)
      if (!reason.trim()) throw new Error('Enter an override reason.')
      const plan = alternativePlan(order, destination)
      if (JSON.stringify(order.plan) === JSON.stringify(plan)) throw new Error('The proposed allocation is unchanged.')
      order.proposal = { plan, reason: reason.trim(), consented: order.request.fulfillment.kind !== 'pickup' || destination === order.plan.destination }
      order.audit.push(record(viewer, 'override proposed', reason.trim()))
      if (!order.proposal.consented) announce(order, 'We proposed a different pickup branch. Review it before approving the change.')
      notify()
    },
    consentToPickup(viewer: Viewer, id: string, destination: Branch) {
      const order = getOrder(viewer, id)
      requireOverride(order)
      if (!owns(viewer, order) || order.request.fulfillment.kind !== 'pickup' || order.proposal?.plan.destination !== destination) {
        throw new Error('The order owner must authorize the proposed pickup location.')
      }
      if (order.proposal.consented) return
      order.proposal.consented = true
      order.audit.push(record(viewer, 'pickup change authorized', destination))
      notify()
    },
    applyPlan(viewer: Viewer, id: string) {
      requireAdmin(viewer)
      const order = getOrder(viewer, id)
      requireOverride(order)
      const proposal = order.proposal
      if (!proposal?.consented) throw new Error('Customer authorization is required for the proposed pickup change.')
      const plan = alternativePlan(order, proposal.plan.destination)
      if (JSON.stringify(proposal.plan) !== JSON.stringify(plan)) throw new Error('Alternative availability changed. Review a fresh proposal.')
      for (const line of holds(order)) post(order, line, 'reallocated', viewer, proposal.reason, 0, -line.quantity)
      for (const transfer of related(order)) {
        transfer.state = 'superseded'
        transfer.events.push(record(viewer, 'superseded', proposal.reason))
      }
      order.plan = plan
      order.planVersion++
      order.planHistory.push(plan)
      for (const line of holds(order)) post(order, line, 'reallocated', viewer, proposal.reason, 0, line.quantity)
      order.audit.push(record(viewer, 'override applied', proposal.reason))
      order.proposal = undefined
      if (order.state === 'confirmed') generateTransfers(order, viewer)
      announce(order, 'Your order preparation plan has been updated.')
      notify()
    },
    prepare(viewer: Viewer, id: string, complete: boolean) {
      const order = getOrder(viewer, id)
      if (viewer.role === 'customer' || !order.request.consolidate || !ready(order) || !policies[order.plan.destination].active ||
        !policies[order.plan.destination][order.request.fulfillment.kind] || isMethod(order.request.method) && !facts(order)?.payment.clearanceEligible) {
        throw new Error('Preparation requires all confirmed units at the eligible fulfillment branch without a payment or cancellation hold.')
      }
      if (order.preparation === 'ready' || !complete && order.preparation === 'preparing') return
      if (complete && order.preparation !== 'preparing') throw new Error('Start preparation before marking the order ready.')
      order.preparation = complete ? 'ready' : 'preparing'
      order.audit.push(record(viewer, order.preparation, 'Consolidated confirmed inventory verified at the destination'))
      if (complete) {
        announce(order, 'Order preparation complete.')
        announce(order, order.request.fulfillment.kind === 'pickup' ? 'Ready for pickup.' : 'Ready for delivery.')
      }
      notify()
    },
    advance(viewer: Viewer, hours: number) {
      requireAdmin(viewer)
      const next = offset + hours * 3_600_000
      if (!Number.isFinite(next) || hours <= 0 || !Number.isFinite(new Date(now().getTime() + next).getTime())) throw new Error('Enter a positive number of preview hours.')
      offset = next
      notify()
    },
    expire(viewer: Viewer) {
      requireAdmin(viewer)
      let expired = 0
      for (const order of orders.values()) {
        if (order.state !== 'temporary' || !order.deadline || clock().getTime() < Date.parse(order.deadline)) continue
        const payment = facts(order)
        if (payment?.pending || payment?.payment.verified) continue
        if (order.wallet) wallet.release(customer(order.owner), order.wallet, 'cancelled')
        move(order, 'expired', viewer, 'Eligible unpaid electronic deadline reached')
        expired++
      }
      if (expired) notify()
      return expired
    },
  }
}

export const reservationPreview = auditedPreview(createReservationPreview(), { decideTransfer: 'Stock transfer approval' })
