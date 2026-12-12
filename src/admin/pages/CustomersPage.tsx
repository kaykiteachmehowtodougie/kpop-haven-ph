import { useState, type FormEvent } from 'react'
import { useAdmin } from '../context'
import { money } from '../../utils/money'
import { orderTotal, saleOrders } from '../metrics'
import type { Customer } from '../model'
import Icon from '../components/Icon'
import { Confirm, DataTable, Notice, PageHeading, PanelHead } from '../components/Workspace'
import OrderTable from '../orders/OrderTable'

export default function CustomersPage() {
  const { role, customers, setCustomers, orders, connected } = useAdmin()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All customers')
  const [adding, setAdding] = useState(false)
  const [selected, setSelected] = useState<Customer>()
  const [removing, setRemoving] = useState<Customer>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const allowed = role === 'admin'
  const rows = customers.map((customer) => {
    const purchases = orders.filter((order) => order.customerId === customer.id && order.status !== 'Cancelled')
    return { customer, count: purchases.length, spent: saleOrders(purchases).reduce((total, order) => total + orderTotal(order), 0) }
  }).filter(({ customer, count }) => (customer.name + ' ' + customer.email).toLowerCase().includes(query.trim().toLowerCase()) &&
    (filter === 'All customers' || (filter === 'Has orders' ? count > 0 : count === 0)))

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    const email = String(form.get('email')).trim().toLowerCase()
    if (!name || customers.some((customer) => customer.email === email)) {
      setError('Enter a name and an unused sample email.')
      return
    }
    setCustomers((current) => [...current, { id: crypto.randomUUID(), name, email }])
    setError(''); setAdding(false); setNotice('Sample customer added.')
  }

  return <>
    <PageHeading title="Customers" description={connected ? 'Customer management preview. Use Orders for hosted purchases.' : 'View fictional customer profiles, activity and purchase history.'} />
    <section className="workspace-tools">
      <div className="management-summary"><strong>{customers.length}</strong><span>customer records</span></div>
      {allowed && <button className="primary" type="button" onClick={() => { setAdding(!adding); setError('') }}>
        {adding ? 'Close form' : '+ Add customer'}
      </button>}
    </section>
    <Notice text={notice} dismiss={() => setNotice('')} />
    {allowed && adding && <form className="add-form panel admin-form" aria-label="Add sample customer" onSubmit={add}>
      <p className="sample-label">Use fictional contact information, such as fan@example.com.</p>
      <label>Full name<input name="name" required /></label>
      <label>Email address<input name="email" type="email" required /></label>
      <button className="primary" type="submit">Save customer</button>
      {error && <p role="alert" className="form-error">{error}</p>}
    </form>}
    <section className="product-filter-bar panel" aria-label="Customer filters">
      <label className="product-search"><Icon name="search" size={16} />
        <input aria-label="Search customers" placeholder="Search customer or email…" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <label><span>Purchase activity</span><select value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option>All customers</option><option>Has orders</option><option>No orders</option>
      </select></label>
    </section>
    {!connected && selected && <section className="panel orders-panel" aria-label="Customer details">
      <PanelHead title={selected.name} description={selected.email}><button type="button" onClick={() => setSelected(undefined)}>Close details</button></PanelHead>
      <OrderTable orders={orders.filter((order) => order.customerId === selected.id)} empty="No sample purchase history." />
    </section>}
    <section className="panel data-panel">
      <DataTable label="Customers" columns={['Customer', 'Contact', 'Orders', 'Total spent', 'Actions']} empty={!rows.length ? 'No matching customers.' : undefined}>
        {rows.map(({ customer, count, spent }) => <tr key={customer.id}>
          <td><strong>{customer.name}</strong></td><td>{customer.email}</td><td>{connected ? '—' : count}</td><td>{connected ? '—' : money(spent)}</td>
          <td><div className="table-actions">
            {!connected && <button className="row-action" type="button" aria-label={'View ' + customer.name} onClick={() => setSelected(customer)}>View</button>}
            {allowed && <button className="danger-action" type="button" aria-label={'Remove ' + customer.name} onClick={() => setRemoving(customer)}>Remove</button>}
          </div></td>
        </tr>)}
      </DataTable>
    </section>
    {allowed && removing && <Confirm title="Remove sample customer?" message="The customer will be removed from this preview. Historical sample order lines are retained."
      close={() => setRemoving(undefined)} accept={() => {
        setCustomers((items) => items.filter(({ id }) => id !== removing.id))
        if (selected?.id === removing.id) setSelected(undefined)
        setRemoving(undefined); setNotice('Sample customer removed.')
      }} />}
  </>
}
