import { useState } from 'react'
import { money } from '../../utils/money'
import { useAdmin } from '../context'
import type { Voucher } from '../model'
import { DataTable, Dialog, Notice, PageHeading, Status } from '../components/Workspace'
import VoucherForm from '../vouchers/VoucherForm'

export default function VouchersPage() {
  const { vouchers, setVouchers } = useAdmin()
  const [filter, setFilter] = useState('All')
  const [editor, setEditor] = useState<Voucher | 'new'>()
  const [notice, setNotice] = useState('')
  const visible = vouchers.filter((item) => filter === 'All' || (filter === 'Active' ? item.status === 'Active' : item.status !== 'Active'))
  return <>
    <PageHeading title="Vouchers" description="Monitor sample discounts and free-shipping offers." />
    <section className="workspace-tools">
      <div className="segmented" aria-label="Voucher status">
        {['All', 'Active', 'Inactive'].map((value) => <button type="button" key={value} className={filter === value ? 'selected' : ''}
          aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}
      </div>
      <button className="primary" type="button" onClick={() => setEditor('new')}>+ Add voucher</button>
    </section>
    <Notice text={notice} dismiss={() => setNotice('')} />
    <section className="panel data-panel"><DataTable label="Vouchers" columns={['Code', 'Discount', 'Minimum spend', 'Uses', 'Status', 'Actions']}
      empty={!visible.length ? 'No vouchers found.' : undefined}>
      {visible.map((item) => <tr key={item.id}>
        <td><strong>{item.code}</strong></td>
        <td>{item.type === 'Percent' ? item.value + '%' : item.type === 'Fixed amount' ? money(item.value) : 'Free shipping'}</td>
        <td>{money(item.minimum)}</td><td>{item.uses} / {item.limit}</td><td><Status value={item.status} /></td>
        <td><button className="row-action" type="button" aria-label={'Edit ' + item.code} onClick={() => setEditor(item)}>Edit</button></td>
      </tr>)}
    </DataTable></section>
    {editor && <Dialog title={editor === 'new' ? 'Add sample voucher' : 'Edit sample voucher'} close={() => setEditor(undefined)}>
      <VoucherForm item={editor === 'new' ? undefined : editor} existing={vouchers} close={() => setEditor(undefined)} save={(value) => {
        setVouchers((items) => editor === 'new' ? [...items, value] : items.map((item) => item.id === value.id ? value : item))
        setEditor(undefined); setNotice('Sample voucher saved.')
      }} />
    </Dialog>}
  </>
}
