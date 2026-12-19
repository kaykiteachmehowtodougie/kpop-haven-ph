import { useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { branches, type Branch } from '../../admin/model'
import { usePageTitle } from '../../hooks/usePageTitle'
import { paymentAdmin, paymentCustomer, paymentPreview } from '../payment-preview/service'
import { pesos, positiveAmount } from '../payment-preview/model'
import { useSupportRead } from '../support/SupportComponents'
import { ticketDate } from '../support/tickets'
import { walletLabels, walletOwners, type CheckoutOption, type CheckoutRecord, type QuoteRequest, type WalletEntry } from './model'
import { walletPreview, type WalletDashboard } from './service'

const customerId = walletOwners[0].id
const checkedMoney = (raw: string) => {
  const amount = positiveAmount(raw)
  if (!amount) throw new Error('Enter a positive PHP amount with up to two decimal places.')
  return amount
}
const date = (value: string) => ticketDate(value) + ' (Manila)'

function Action({ label, run, fields, updated }: {
  label: string; run: (data: FormData) => void | Promise<void>; fields?: ReactNode; updated: () => void
}) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  return <form aria-label={label} onSubmit={async event => {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const values = new FormData(form)
    setError(''); setSaving(true)
    try { await run(values); form.reset(); updated() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'The fictional action could not be saved.') }
    finally { setSaving(false) }
  }}>
    <fieldset className="support-fields" disabled={saving}>
      {fields}
      <div><button className="btn btn-secondary row-action" type="submit">{saving ? 'Saving preview…' : label}</button></div>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </form>
}

function Balance({ balance }: { balance: WalletDashboard['balance'] }) {
  return <dl className="support-meta" aria-label="Wallet balance">
    <div><dt>Total wallet balance</dt><dd>{pesos(balance.total)}</dd></div>
    <div><dt>Available credit</dt><dd>{pesos(balance.available)}</dd></div>
    <div><dt>Reserved credit</dt><dd>{pesos(balance.reserved)}</dd></div>
  </dl>
}

function History({ history }: { history: WalletDashboard['history'] }) {
  const [type, setType] = useState('')
  const shown = history.filter(row => !type || row.kind === type).reverse()
  const amount = (row: WalletEntry) => row.walletChange
    ? (row.walletChange > 0 ? 'Credit ' : 'Debit ') + pesos(Math.abs(row.walletChange))
    : pesos(row.amount) + (row.reservedChange > 0 ? ' held' : ' released')
  return <section className="support-card">
    <h3>Wallet transaction history</h3>
    <label className="support-field">Transaction type
      <select value={type} onChange={event => setType(event.target.value)}><option value="">All transactions</option>
        {Object.entries(walletLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    {shown.length === 0 ? <p role="status">No wallet transactions match this filter.</p>
      : <ul className="support-list" aria-label="Wallet transactions">{shown.map(row => <li key={row.id}>
        <div>
          <strong>{row.id} · {walletLabels[row.kind]}</strong><p>{date(row.at)} · {amount(row)}</p>
          <p>Related reference: {row.related}{row.source ? ' · ' + row.source : ''}</p>
          {row.sourceId && <p>Approved resolution: {row.sourceId}</p>}
          {row.consentAt && <p>Customer consent: {date(row.consentAt)}</p>}
          <p>Balance after entry: {pesos(row.running)} · Reserved: {pesos(row.runningReserved)}</p>
          {(row.reason || row.evidence) && <p>{row.reason} {row.evidence}</p>}
          <small>{row.actor}</small>
        </div>
        <span className="support-status">{row.kind === 'reservation' ? 'Hold recorded' : 'Posted'}</span>
      </li>)}</ul>}
  </section>
}

function Checkout({ available, updated }: { available: number; updated: () => void }) {
  const [choice, setChoice] = useState<Omit<QuoteRequest, 'credit'>>({ branch: 'Talisay', fulfillment: 'delivery', basket: 'standard', voucher: '' })
  const [useCredit, setUseCredit] = useState(false)
  const [amount, setAmount] = useState('')
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [reserved, setReserved] = useState('')
  const [error, setError] = useState('')
  const field = <K extends keyof typeof choice>(name: K, value: typeof choice[K]) => {
    setChoice(previous => ({ ...previous, [name]: value })); setError('')
  }
  const calculate = () => ({ ...choice, credit: useCredit && amount.trim() ? checkedMoney(amount) : 0 })
  let quote
  let quoteError
  try { quote = walletPreview.quote(paymentCustomer, calculate()) }
  catch (problem) { quoteError = problem instanceof Error ? problem.message : 'Quote unavailable.' }

  return <section className="support-card" aria-label="Wallet checkout preview">
    <h3>Fictional wallet checkout</h3>
    <p>Available credit: <strong>{pesos(available)}</strong>. This preview reserves credit without placing an order.</p>
    <form aria-label="Reserve fictional credit" onSubmit={event => {
      event.preventDefault()
      try { setReserved(walletPreview.reserve(paymentCustomer, key, calculate())); setError(''); updated() }
      catch (problem) { setError(problem instanceof Error ? problem.message : 'The credit could not be reserved.') }
    }}>
      <fieldset className="support-fields" disabled={Boolean(reserved)}>
        <label className="support-field">Branch<select name="branch" value={choice.branch} onChange={event => field('branch', event.target.value as Branch)}>
          {branches.map(branch => <option key={branch}>{branch}</option>)}
        </select></label>
        <label className="support-field">Fictional basket<select value={choice.basket} onChange={event => field('basket', event.target.value as CheckoutOption)}>
          <option value="standard">Standard · ₱1,200.00</option><option value="large">Large · ₱2,600.00</option>
        </select></label>
        <label className="support-field">Fulfillment<select value={choice.fulfillment} onChange={event => field('fulfillment', event.target.value as QuoteRequest['fulfillment'])}>
          <option value="delivery">Delivery</option><option value="pickup">Pickup</option>
        </select></label>
        <label className="support-field">Voucher code<input name="voucher" value={choice.voucher} onChange={event => field('voucher', event.target.value)} maxLength={40} /></label>
        <label><input type="checkbox" checked={useCredit} onChange={event => { setUseCredit(event.target.checked); setError('') }} /> Apply wallet credit</label>
        {useCredit && <label className="support-field">Store credit amount (PHP)
          <input name="credit" inputMode="decimal" value={amount} onChange={event => { setAmount(event.target.value); setError('') }} />
        </label>}
        {useCredit && <div><button type="button" className="btn btn-secondary" onClick={() => {
          try {
            const total = walletPreview.quote(paymentCustomer, { ...choice, credit: 0 }).total
            setAmount((Math.min(available, total) / 100).toFixed(2))
            setError('')
          } catch (problem) { setError(problem instanceof Error ? problem.message : 'Quote unavailable.') }
        }}>Use maximum available</button></div>}
        {!reserved && quote && <dl className="support-meta" aria-label="Wallet quote">
          <div><dt>Merchandise</dt><dd>{pesos(quote.merchandise)}</dd></div>
          <div><dt>Voucher discount</dt><dd>{pesos(quote.discount)}</dd></div>
          <div><dt>Shipping</dt><dd>{pesos(quote.shipping)}</dd></div>
          <div><dt>Order total</dt><dd>{pesos(quote.total)}</dd></div>
          <div><dt>Wallet tender</dt><dd>{pesos(quote.wallet)}</dd></div>
          <div><dt>Remaining payable</dt><dd>{pesos(quote.externalDue)}</dd></div>
        </dl>}
        {!reserved && (error || quoteError) && <p role="alert">{error || quoteError}</p>}
        <div><button className="btn btn-primary" type="submit" disabled={!quote?.wallet}>Reserve fictional credit</button></div>
      </fieldset>
    </form>
    {reserved && <>
      <p role="status">Credit reserved for {reserved}.</p>
      <button className="btn btn-secondary" type="button" onClick={() => {
        setKey(crypto.randomUUID()); setReserved(''); setUseCredit(false); setAmount('')
      }}>Start another fictional checkout</button>
    </>}
  </section>
}

function Allocations({ rows, admin, updated }: { rows: CheckoutRecord[]; admin: boolean; updated: () => void }) {
  return <section className="support-card">
    <h3>Fictional checkout allocations</h3>
    {rows.length === 0 ? <p>No credit reservations yet.</p> : rows.map(row => <div className="support-card" key={row.id}>
      <strong>{row.id} · {row.quote.branch}</strong>
      <p className="support-status" data-wallet-state={row.state}>{row.state}</p>
      <p>Original allocation: {pesos(row.quote.wallet)} wallet · {pesos(row.quote.externalDue)} external.</p>
      {row.state === 'reserved' && (admin
        ? <Action label="Settle fictional checkout" updated={updated} run={values => walletPreview.consume(paymentAdmin, row.id, values.has('external'))}
          fields={row.quote.externalDue > 0 && <label><input name="external" type="checkbox" required /> I verified the fictional external portion.</label>} />
        : <div className="support-actions">
          <Action label="Release after cancellation" updated={updated} run={() => walletPreview.release(paymentCustomer, row.id, 'cancelled')} />
          <Action label="Release after checkout failure" updated={updated} run={() => walletPreview.release(paymentCustomer, row.id, 'checkout-failed')} />
        </div>)}
      {row.state === 'consumed' && admin && <Action label="Restore eligible wallet credit" updated={updated}
        run={values => walletPreview.restore(paymentAdmin, row.id, String(values.get('reason') ?? ''), values.has('eligible'))}
        fields={<>
          <label className="support-field">Cancellation and approval reason<textarea name="reason" required maxLength={300} rows={2} /></label>
          <label><input name="eligible" type="checkbox" required /> I confirmed cancellation eligibility for the wallet portion of this fictional order.</label>
        </>} />}
    </div>)}
  </section>
}

export function CustomerWallet() {
  usePageTitle('Store credit wallet preview')
  const [revision, setRevision] = useState(0)
  const dashboard = walletPreview.customer(paymentCustomer)
  const refresh = () => setRevision(value => value + 1)
  return <section className="account-section support-page">
    <h2>Store credit wallet preview</h2>
    <p>Fictional balances. Payment and refund credit stays with this customer and does not expire.</p>
    <div className="support-actions">
      <Link to="/admin/wallet" className="btn btn-secondary">Switch to Administrator wallet preview</Link>
      <Link to="/account/payment-verification" className="btn btn-secondary">Payment proof preview</Link>
    </div>
    {revision > 0 && <p key={revision} role="status">Fictional wallet updated.</p>}
    <Balance balance={dashboard.balance} />
    <section className="support-card">
      <h3>Approved refunds</h3>
      {dashboard.refunds.map(row => <div key={row.id}>
        <p>{row.id} · {pesos(row.amount)}</p>
        {row.issued ? <p>Credit issued in preview.</p> : row.consentAt ? <p>Consent recorded. Administrator issuance pending.</p>
          : <Action label="Consent to store credit" updated={refresh} run={() => walletPreview.consentToRefundCredit(paymentCustomer, row.id)} />}
      </div>)}
    </section>
    <Checkout available={dashboard.balance.available} updated={refresh} />
    <Allocations rows={dashboard.checkouts} admin={false} updated={refresh} />
    <History history={dashboard.history} />
  </section>
}

export function AdminWallet() {
  usePageTitle('Wallet management preview')
  const [owner, setOwner] = useState<string>(customerId)
  const [notice, setNotice] = useState('')
  const load = useCallback(async () => ({
    credits: await paymentPreview.approvedWalletCredits(paymentAdmin, owner),
    dashboard: walletPreview.admin(paymentAdmin, owner),
  }), [owner])
  const { state, refresh } = useSupportRead(load, true)
  const updated = () => { setNotice('Fictional wallet action recorded.'); refresh() }
  return <div className="support-page">
    <div className="page-heading"><div><h1>Wallet management preview</h1><p>Administrator · fictional ledger and approvals</p></div></div>
    <div className="support-actions">
      <Link to="/account/wallet" className="row-action">Switch to customer wallet preview</Link>
      <Link to="/admin/payment-verification" className="row-action">Payment verification</Link>
    </div>
    <label className="support-field">Fictional customer<select value={owner} onChange={event => { setOwner(event.target.value); setNotice('') }}>
      {walletOwners.map(row => <option value={row.id} key={row.id}>{row.name} · {row.id}</option>)}
    </select></label>
    {notice && <p role="status">{notice}</p>}
    {state.status !== 'ready' ? (state.status === 'loading' ? <p role="status">Loading fictional wallet…</p>
      : <div><p role="alert">The fictional wallet could not load.</p><button className="row-action" onClick={refresh}>Try again</button></div>) : <>
        <Balance balance={state.data.dashboard.balance} />
        <section className="support-card">
          <h2>Approved credit requests</h2>
          {!state.data.credits.length && !state.data.dashboard.refunds.some(row => !row.issued) && <p>No pending approved requests.</p>}
          {state.data.dashboard.refunds.filter(row => !row.issued).map(row => <div key={row.id}>
            <p>{row.id} · Approved refund · {pesos(row.amount)}</p>
            {row.consentAt ? <Action label="Issue approved refund credit" updated={updated} run={() => walletPreview.issueRefundCredit(paymentAdmin, row.id)} />
              : <p>Awaiting customer consent.</p>}
          </div>)}
          {state.data.credits.map(row => <div key={row.id}>
            <p>{row.order} · Approved overpayment · {pesos(row.amount)}</p>
            <Action label="Issue approved overpayment credit" updated={updated}
              run={() => paymentPreview.manageDiscrepancy(paymentAdmin, row.order, { kind: 'complete', refundReference: '', originalMethodConfirmed: false })} />
          </div>)}
        </section>
        <section className="support-card">
          <h2>Corrective adjustment</h2>
          <Action key={owner} label="Record corrective adjustment" updated={updated} run={values => walletPreview.adjust(paymentAdmin, owner, {
            kind: values.get('kind') === 'corrective-debit' ? 'corrective-debit' : 'corrective-credit',
            amount: checkedMoney(String(values.get('amount') ?? '')), reason: String(values.get('reason') ?? ''),
            evidence: String(values.get('evidence') ?? ''), confirmed: values.has('confirmed'),
          })} fields={<>
            <label className="support-field">Adjustment type<select name="kind"><option value="corrective-credit">Corrective credit</option><option value="corrective-debit">Corrective debit</option></select></label>
            <label className="support-field">Amount (PHP)<input name="amount" required inputMode="decimal" /></label>
            <label className="support-field">Reason<textarea name="reason" required maxLength={300} rows={2} /></label>
            <label className="support-field">Fictional evidence reference<input name="evidence" required placeholder="DEMO-ADJ-ABC" maxLength={55} /></label>
            <label><input type="checkbox" name="confirmed" required /> Confirm this fictional adjustment.</label>
          </>} />
        </section>
        <Allocations rows={state.data.dashboard.checkouts} admin updated={updated} />
        <History key={owner} history={state.data.dashboard.history} />
      </>}
  </div>
}
