import { useCallback, useEffect, useRef, useState } from 'react'
import { orderDate } from '../../features/orders/orderRules'
import { money } from '../../utils/money'
import Icon from '../components/Icon'
import { DataTable, Dialog, Notice, PageHeading, Status } from '../components/Workspace'
import { reportDataset } from '../reports/FinancialSummary'
import { useReport } from '../reports/report-api'
import ConnectedVoucherForm from '../vouchers/ConnectedVoucherForm'
import { changeVoucherActivation, readVoucherWorkspace, saveConnectedVoucher, voucherPageSize,
  type ConnectedVoucher, type VoucherStatusFilter } from '../vouchers/voucher-api'

const filters = [{ value: 'all', label: 'All' }, { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' }] as const

function discount(voucher: ConnectedVoucher) {
  if (voucher.kind === 'percentage') return `${voucher.amount / 100}%`
  return voucher.kind === 'fixed' ? money(voucher.amount / 100) : 'Free shipping'
}

function validityDate(value: string) {
  if (value === 'infinity') return 'No expiry'
  if (value === '-infinity') return 'No start date'
  return Number.isFinite(Date.parse(value)) ? orderDate(value) : '—'
}

export default function ConnectedVouchersPage() {
  const [filter, setFilter] = useState<VoucherStatusFilter>('all')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [editor, setEditor] = useState<ConnectedVoucher | 'new'>()
  const [activation, setActivation] = useState<ConnectedVoucher>()
  const [busy, setBusy] = useState(false)
  const operation = useRef(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const pendingSearch = query.trim() !== search
  useEffect(() => {
    if (!pendingSearch) return
    const timeout = window.setTimeout(() => { setSearch(query.trim()); setOffset(0) }, 250)
    return () => window.clearTimeout(timeout)
  }, [pendingSearch, query])
  const load = useCallback((signal: AbortSignal) => readVoucherWorkspace(search, filter, offset, signal), [search, filter, offset])
  const report = useReport(load, !pendingSearch)
  const { data } = report
  const categoryNames = new Map(data?.categories.map((category) => [category.id, category.name]))

  function close() {
    if (busy) return
    setEditor(undefined)
    setActivation(undefined)
    setError('')
  }

  async function update(action: () => Promise<void>, message: string) {
    if (operation.current) return
    operation.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      setEditor(undefined)
      setActivation(undefined)
      setNotice(message)
      setOffset(0)
      report.retry()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update the voucher.')
    } finally {
      operation.current = false
      setBusy(false)
    }
  }

  return <>
    <PageHeading title="Vouchers" description="Manage discounts and free-shipping offers." />
    {data && <p className="notice report-environment" role="status">{reportDataset(data.environment)}</p>}
    <section className="workspace-tools">
      <div className="segmented" aria-label="Voucher status">
        {filters.map(({ value, label }) => <button type="button" key={value} className={filter === value ? 'selected' : ''}
          aria-pressed={filter === value} onClick={() => { setFilter(value); setOffset(0) }}>{label}</button>)}
      </div>
      <button type="button" className="primary" disabled={!data} onClick={() => { setError(''); setEditor('new') }}>+ Add voucher</button>
    </section>
    <section className="product-filter-bar panel" aria-label="Voucher filters">
      <label className="product-search"><Icon name="search" size={16} />
        <input aria-label="Search vouchers" placeholder="Search voucher code…" maxLength={254} value={query}
          onChange={(event) => setQuery(event.target.value)} />
      </label>
      {(query || filter !== 'all') && <button className="clear-filters" type="button" onClick={() => {
        setQuery(''); setSearch(''); setFilter('all'); setOffset(0)
      }}>Clear voucher filters</button>}
    </section>
    <Notice text={notice} dismiss={() => setNotice('')} />
    {report.error && <p role="alert">Could not load vouchers. <button type="button" onClick={report.retry}>Retry</button></p>}
    {!data && !report.error && <p role="status">{pendingSearch ? 'Updating voucher search…' : 'Loading vouchers…'}</p>}
    {data && <section className="panel data-panel">
      <DataTable label="Vouchers" columns={['Code', 'Discount', 'Minimum spend', 'Validity (PHT)', 'Eligibility', 'Uses', 'Status', 'Actions']}
        empty={!data.vouchers.length ? 'No vouchers found.' : undefined}>
        {data.vouchers.map((voucher) => <tr key={voucher.id}>
          <td><strong>{voucher.code}</strong></td><td>{discount(voucher)}</td><td>{money(voucher.minimum_centavos / 100)}</td>
          <td>{validityDate(voucher.starts_at)}<br />to {validityDate(voucher.expires_at)}</td>
          <td>{voucher.category_ids.length ? voucher.category_ids.map((id) => categoryNames.get(id)).join(', ') : 'All categories'}
            {voucher.kind === 'free_shipping' && <><br />Delivery only</>}</td>
          <td>{voucher.redeemed} redeemed · {voucher.reserved} reserved<br />{voucher.released} released<br />
            Total limit: {voucher.maximum_uses ?? 'Unlimited'}<br />Per customer: {voucher.per_customer_uses ?? 'Unlimited'}</td>
          <td><Status value={voucher.status} /></td>
          <td><div className="table-actions">
            <button className="row-action" type="button" aria-label={'Edit ' + voucher.code}
              onClick={() => { setError(''); setEditor(voucher) }}>Edit</button>
            <button className="row-action" type="button" aria-label={(voucher.enabled ? 'Deactivate ' : 'Activate ') + voucher.code}
              onClick={() => { setError(''); setActivation(voucher) }}>{voucher.enabled ? 'Deactivate' : 'Activate'}</button>
          </div></td>
        </tr>)}
      </DataTable>
      {(offset > 0 || offset + voucherPageSize < data.total) && <div className="workspace-tools" role="group" aria-label="Voucher pages">
        <button type="button" className="row-action" disabled={!offset} onClick={() => setOffset(offset - voucherPageSize)}>Previous</button>
        <button type="button" className="row-action" disabled={offset + voucherPageSize >= data.total}
          onClick={() => setOffset(offset + voucherPageSize)}>Next</button>
      </div>}
    </section>}
    {data && editor && <Dialog title={editor === 'new' ? 'Add voucher' : 'Edit voucher'} close={close}>
      <ConnectedVoucherForm voucher={editor === 'new' ? undefined : editor} categories={data.categories} busy={busy} error={error}
        close={close} save={(input) => { void update(() => saveConnectedVoucher(input), 'Voucher ' + input.p_code + ' saved.') }} />
    </Dialog>}
    {activation && <Dialog title={activation.enabled ? 'Deactivate voucher?' : 'Activate voucher?'} close={close}>
      <p>{activation.enabled ? `${activation.code} will be unavailable for new checkouts. Existing orders keep their discounts.`
        : `${activation.code} can be used during its validity period, subject to eligibility and use limits.`}</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="row-action" disabled={busy} onClick={close}>Cancel</button>
        <button type="button" className="primary" disabled={busy} onClick={() => {
          void update(() => changeVoucherActivation(activation),
            `Voucher ${activation.code} ${activation.enabled ? 'deactivated' : 'enabled'}.`)
        }}>{busy ? 'Saving…' : activation.enabled ? 'Confirm deactivation' : 'Confirm activation'}</button>
      </div>
    </Dialog>}
  </>
}
