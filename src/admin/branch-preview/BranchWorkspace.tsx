import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { DataTable, PageHeading, PanelHead, Status } from '../components/Workspace'
import Icon from '../components/Icon'
import { useAuditEntry } from '../security-audit/useAuditEntry'
import { useAdmin } from '../context'
import { money } from '../../utils/money'
import { branchPages, canOpenBranchPreview, type BranchPage, type PreviewAction, type readBranchWork } from './preview'

type Work = ReturnType<typeof readBranchWork>[number]
const branchRoot = '/admin/branch'
const pageLink = (page: BranchPage) => page ? `${branchRoot}/${page}` : branchRoot
const peso = (centavos: number) => money(centavos / 100)

export function PreviewDenied() {
  const { preview } = useAdmin()
  useAuditEntry('Unauthorized operation', false)
  return <>
    <PageHeading title="Preview access unavailable" description="This fictional account has no permission to open this workspace." />
    <Link className="row-action" to={preview?.actor?.role === 'manager' && preview.actor.active ? branchRoot : '/admin/login'}>Return to your preview</Link>
  </>
}

export function LegacyWorkspaceAccess() {
  const { preview } = useAdmin()
  const { pathname } = useLocation()
  if (!preview) return <Outlet />
  if (preview.actor?.role === 'manager' && preview.actor.active && /^\/admin\/?$/i.test(pathname)) return <Navigate to={branchRoot} replace />
  return preview.actor?.active && preview.actor.role !== 'manager' ? <Outlet /> : <PreviewDenied />
}

function BranchPanel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel data-panel"><PanelHead title={title} />{children}</section>
}

function ActionStatus() {
  const { preview } = useAdmin()
  return preview?.result && <p role={preview.result.ok ? 'status' : 'alert'}>{preview.result.message}</p>
}

function Dashboard({ work }: { work: Work }) {
  const paid = work.orders.filter(order => order.payment === 'Settled')
  const stats = [
    { page: 'reports', icon: 'chart', label: 'Settled sales', value: peso(paid.reduce((sum, order) => sum + order.amount, 0)) },
    { page: 'orders', icon: 'bag', label: 'Orders pending processing', value: work.orders.filter(order => order.fulfillment === 'Pending').length },
    { page: 'inventory', icon: 'box', label: 'Units on hand', value: work.stock.reduce((sum, item) => sum + item.onHand, 0) },
    { page: 'inventory', icon: 'box', label: 'Low-stock items', value: work.stock.filter(item => item.onHand - item.held <= 3).length },
    { page: 'support', icon: 'ticket', label: 'Open and in-review tickets', value: work.tickets.filter(item => item.status !== 'Escalated').length },
    { page: 'payments', icon: 'ticket', label: 'Receipts awaiting review', value: work.evidence.filter(item => item.review === 'Pending').length },
    { page: 'transfers', icon: 'box', label: 'Transfer requests', value: work.transfers.length },
  ] as const
  return <>
    <BranchPanel title={`${work.branch} operations`}>
      <ul className="branch-preview-stats">{stats.map(({ page, icon, label, value }) => <li key={label}>
        <Link className="branch-metric" to={pageLink(page)}>
          <span className="branch-metric-icon"><Icon name={icon} size={17} /></span>
          <span className="branch-metric-value">{value}</span><span className="branch-metric-label">{label}</span>
        </Link>
      </li>)}</ul>
    </BranchPanel>
    <div className="branch-dashboard-details">
      <Staff work={work} />
      <BranchPanel title="Branch workspaces"><ul className="branch-preview-links">{branchPages.filter(page => page.path).map(page =>
        <li key={page.path}><Link to={pageLink(page.path)}><Icon name={page.icon} size={16} /><span>{page.label}</span><Icon name="chevron" size={14} /></Link></li>)}</ul></BranchPanel>
    </div>
  </>
}

function Staff({ work }: { work: Work }) {
  const { preview } = useAdmin()
  return <BranchPanel title="Staff activity">
    <DataTable label={`${work.branch} staff activity`} columns={['Fictional account', 'Assignment', 'Latest activity']}>
      {preview?.staffActivity(work.branch).map(staff => <tr key={staff.id}><td>{staff.name}</td><td>{staff.activity}</td>
        <td>{staff.recent ? `${staff.recent.action.replaceAll('-', ' ')} · ${staff.recent.item}` : '—'}</td></tr>)}
    </DataTable>
  </BranchPanel>
}

function Orders({ work, submit }: { work: Work; submit: (action: PreviewAction) => void }) {
  return <>
    <BranchPanel title="Order activity">
      <DataTable label={`${work.branch} orders`} columns={['Reference', 'Total', 'Tender', 'Payment', 'Fulfillment', 'Action']}>
        {work.orders.map(order => <tr key={order.id}>
          <td>{order.id}</td><td>{peso(order.amount)}</td><td>{order.tender}</td><td>{order.payment}</td><td>{order.fulfillment}</td>
          <td>{order.payment === 'Settled' && order.fulfillment === 'Pending' && <button className="row-action" type="button"
            onClick={() => submit({ type: 'process-order', id: order.id, branch: work.branch })}>Start processing</button>}</td>
        </tr>)}
      </DataTable>
    </BranchPanel>
    <BranchPanel title="Reservation and fulfillment"><p>{work.reservation}</p><p>{work.delivery}</p></BranchPanel>
  </>
}

function Payments({ work, submit }: { work: Work; submit: (action: PreviewAction) => void }) {
  return <>
    <BranchPanel title="Electronic receipt evidence">
      <p>Verify receipt facts for this branch. Settlement, refunds, credit adjustments and discrepancy decisions remain with the Organization Administrator.</p>
      <DataTable label={`${work.branch} payment evidence`} columns={['Receipt', 'Order', 'Method', 'Reported', 'Expected', 'Review', 'Action']}>
        {work.evidence.map(receipt => <tr key={receipt.id}>
          <td>{receipt.id}</td><td>{receipt.order}</td><td>{receipt.method}</td><td>{peso(receipt.reported)}</td><td>{peso(receipt.expected)}</td>
          <td>{receipt.review}</td><td>{receipt.review === 'Pending' && <button className="row-action" type="button"
            onClick={() => submit({ type: 'verify-evidence', id: receipt.id, branch: work.branch })}>Verify receipt facts</button>}</td>
        </tr>)}
      </DataTable>
    </BranchPanel>
    <BranchPanel title="Branch reconciliation"><p>{work.reconciliation}</p></BranchPanel>
  </>
}

function Support({ work, submit }: { work: Work; submit: (action: PreviewAction) => void }) {
  return <BranchPanel title="Assigned support cases">
    <DataTable label={`${work.branch} support queue`} columns={['Case', 'Subject', 'Status', 'Action']}>
      {work.tickets.map(ticket => <tr key={ticket.id}><td>{ticket.id}</td><td>{ticket.subject}</td><td>{ticket.status}</td><td>
        {ticket.status === 'Open' && <button className="row-action" type="button" onClick={() => submit({ type: 'review-ticket', id: ticket.id, branch: work.branch })}>Start review</button>}{' '}
        {ticket.status !== 'Escalated' && <button className="row-action" type="button" onClick={() => submit({ type: 'escalate-ticket', id: ticket.id, branch: work.branch })}>Escalate to Admin</button>}
      </td></tr>)}
    </DataTable>
  </BranchPanel>
}

function StockForm({ work, type, label, submit }: { work: Work; type: 'record-count' | 'request-transfer' | 'draft-purchase'; label: string; submit: (action: PreviewAction) => void }) {
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    submit({ type, branch: work.branch, id: String(data.get('item')), units: Number(data.get('units')), reason: String(data.get('reason')) })
  }
  return <form className="admin-form branch-preview-form" onSubmit={save} aria-label={label}>
    <label>Item<select name="item">{work.stock.map(item => <option value={item.id} key={item.id}>{item.product}</option>)}</select></label>
    <label>Units<input name="units" type="number" required min={type === 'record-count' ? 0 : 1} max={999} /></label>
    <label>Reason<input name="reason" required maxLength={180} /></label>
    <button className="primary" type="submit">{label}</button>
  </form>
}

function Inventory({ work, submit }: { work: Work; submit: (action: PreviewAction) => void }) {
  return <BranchPanel title="Stock and cycle counts">
    <DataTable label={`${work.branch} stock`} columns={['Item', 'On hand', 'Held', 'Available', 'Status', 'Last count']}>
      {work.stock.map(item => <tr key={item.id}><td>{item.product}</td><td>{item.onHand}</td><td>{item.held}</td><td>{item.onHand - item.held}</td>
        <td><Status value={item.onHand - item.held <= 3 ? 'Low stock' : 'In stock'} /></td><td>{item.count ? `${item.count.units} · ${item.count.reason}` : '—'}</td></tr>)}
    </DataTable>
    <p>Record a count observation. Stock balances and protected holds require separate approval to change.</p>
    <StockForm work={work} type="record-count" label="Record branch count" submit={submit} />
  </BranchPanel>
}

function Requests({ work, purchase, submit }: { work: Work; purchase: boolean; submit: (action: PreviewAction) => void }) {
  const requests = purchase ? work.drafts : work.transfers
  return <BranchPanel title={purchase ? 'Fictional purchase order drafts' : 'Incoming stock requests'}>
    <p>{purchase ? 'Drafts stay in this preview. Supplier administration, purchasing and approval require a separate authorized workflow.'
      : 'Requests identify a need at this branch. Source selection, approval and custody changes remain in the authorized transfer workflow.'}</p>
    <DataTable label={purchase ? 'Branch purchase drafts' : 'Branch transfer requests'} columns={['Reference', 'Item', 'Units', 'Reason', 'Status']}
      empty={requests.length ? undefined : 'No fictional requests yet.'}>
      {requests.map(item => <tr key={item.id}><td>{item.id}</td><td>{item.item}</td><td>{item.units}</td><td>{item.reason}</td>
        <td>{purchase ? 'Draft' : 'Awaiting Admin review'}</td></tr>)}
    </DataTable>
    <StockForm work={work} type={purchase ? 'draft-purchase' : 'request-transfer'} label={purchase ? 'Prepare purchase draft' : 'Request stock transfer'} submit={submit} />
  </BranchPanel>
}

function BranchPageContents({ work, page, submit }: { work: Work; page: BranchPage; submit: (action: PreviewAction) => void }) {
  switch (page) {
    case '': return <Dashboard work={work} />
    case 'orders': return <Orders work={work} submit={submit} />
    case 'inventory': return <Inventory work={work} submit={submit} />
    case 'support': return <Support work={work} submit={submit} />
    case 'payments': return <Payments work={work} submit={submit} />
    case 'transfers': return <Requests work={work} purchase={false} submit={submit} />
    case 'procurement': return <Requests work={work} purchase submit={submit} />
    case 'staff': return <Staff work={work} />
    case 'delivery': return <BranchPanel title="Branch delivery and returns"><p>{work.delivery}</p><p>{work.returnStatus}</p>
      <p>Liability decisions, evidence access and restocking approval remain in the authorized administrative workflows.</p></BranchPanel>
    case 'reports': return <>
      <Dashboard work={work} />
      <BranchPanel title="Branch action history"><DataTable label="Branch action history" columns={['Actor', 'Record', 'Action', 'Manila time']}
        empty={work.events.length ? undefined : 'No fictional branch activity yet.'}>
        {work.events.map((event, index) => <tr key={index}><td>{event.actor}</td><td>{event.item}</td><td>{event.action.replaceAll('-', ' ')}</td>
          <td>{new Date(event.at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}</td></tr>)}
      </DataTable></BranchPanel>
    </>
  }
}

export default function BranchWorkspace({ page }: { page: BranchPage }) {
  const { preview } = useAdmin()
  const [selected, selectBranch] = useState('')
  if (!preview || !canOpenBranchPreview(preview.actor)) return <PreviewDenied />
  const work = preview.work.find(item => item.branch === selected) ?? preview.work[0]
  if (!work) return <PreviewDenied />
  const title = page ? branchPages.find(item => item.path === page)?.label ?? 'Branch operations'
    : preview.actor?.role === 'manager' ? 'Branch Manager dashboard' : 'Branch operations preview'
  return <>
    <PageHeading title={title} description={`${work.branch} Branch · Fictional operations`}>
      {preview.work.length > 1 && <label>Branch <select value={work.branch} onChange={event => selectBranch(event.target.value)}>
        {preview.work.map(item => <option key={item.branch}>{item.branch}</option>)}
      </select></label>}
    </PageHeading>
    <div className="branch-workspace">
      <ActionStatus />
      <BranchPageContents key={work.branch} work={work} page={page} submit={preview.submit} />
    </div>
  </>
}
