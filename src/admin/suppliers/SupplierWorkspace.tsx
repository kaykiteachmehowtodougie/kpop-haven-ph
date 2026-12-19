import { useState } from 'react'
import { Link, Route, Routes, useNavigate, useParams } from 'react-router'
import { PageHeading, PanelHead, DataTable, Status } from '../components/Workspace'
import { useAdmin } from '../context'
import { SupplierProfileForm, SupplierSelect } from './forms'
import {
  canManageSuppliers, countryName, listSuppliers, supplierClassification, supplierCurrencies, supplierName,
  supplierStatuses, supplierTypes, type DirectoryFilters,
} from './model'
import { applySupplierCommand, type SupplierCommand } from './operations'
import { saveSupplier, useSuppliers } from './supplier-store'
import SupplierDetail from './SupplierDetail'
import ExchangeRates from './ExchangeRates'
import Quotations from './Quotations'
import SupplierComparison from './SupplierComparison'
import { ProcurementLinks } from './ProcurementLinks'
import { procurementDay } from './quotation'
import './suppliers.css'

const indexPath = '/admin/suppliers'
const detailPath = (id: string) => indexPath + '/' + id
const blank: DirectoryFilters = { query: '', type: '', country: '', currency: '', status: '', sort: 'name' }
export type SupplierSave = (command: SupplierCommand) => string | undefined

export default function SupplierWorkspace() {
  const { preview, connected, products } = useAdmin()
  const suppliers = useSuppliers()
  const actor = preview?.actor && { ...preview.actor, verified: preview.security.entryAllowed }
  if (connected || !canManageSuppliers(actor)) return <p className="panel" role="status">Verified Administrator access is required for supplier management.</p>
  const procurement = { actor, suppliers, catalog: products, today: procurementDay() }
  const save = (command: SupplierCommand) =>
    saveSupplier(command, { actor, catalog: products, key: crypto.randomUUID(), at: new Date().toISOString() })
  return <div className="supplier-workspace"><Routes>
    <Route index element={<Directory />} />
    <Route path="new" element={<ProfileEditor save={save} />} />
    <Route path="exchange-rates" element={<ExchangeRates context={procurement} />} />
    <Route path="quotations" element={<Quotations context={procurement} />} />
    <Route path="comparison" element={<SupplierComparison context={procurement} />} />
    <Route path=":supplierId/edit" element={<ProfileEditor edit save={save} />} />
    <Route path=":supplierId" element={<ProfileRoute save={command => {
      const result = save(command)
      if (!result.ok) return result.message
    }} />} />
    <Route path="*" element={<MissingSupplier />} />
  </Routes></div>
}

function Directory() {
  const suppliers = useSuppliers()
  const [filters, setFilters] = useState(blank)
  const countries = [...new Set(suppliers.map(supplier => supplier.country))].sort((a, b) => countryName(a).localeCompare(countryName(b)))
  const matching = listSuppliers(suppliers, filters)
  return <>
    <PageHeading title="Supplier management" description="Manage fictional supplier profiles for Bacolod, Talisay and Silay.">
      <Link to="new" className="row-action primary-action">Add supplier</Link>
    </PageHeading>
    <ProcurementLinks />
    <section className="panel data-panel">
      <PanelHead title="Supplier directory" description="Organization directory · Browser-memory preview" />
      <div className="admin-form supplier-fields supplier-filters">
        <label>Search suppliers<input type="search" value={filters.query} onChange={event => setFilters({ ...filters, query: event.target.value })}
          placeholder="Name, code or country" /></label>
        <SupplierSelect name="type" label="Supplier type" value={filters.type} options={supplierTypes} empty="All supplier types"
          onChange={type => setFilters({ ...filters, type })} />
        <SupplierSelect name="country" label="Country" value={filters.country} options={countries} empty="All countries"
          onChange={country => setFilters({ ...filters, country })} display={countryName} />
        <SupplierSelect name="currency" label="Currency" value={filters.currency} options={supplierCurrencies} empty="All currencies"
          onChange={currency => setFilters({ ...filters, currency })} />
        <SupplierSelect name="status" label="Supplier status" value={filters.status} options={supplierStatuses} empty="All statuses"
          onChange={status => setFilters({ ...filters, status })} />
        <label>Sort by<select value={filters.sort} onChange={event => setFilters({ ...filters, sort: event.target.value as DirectoryFilters['sort'] })}>
          <option value="name">Name A–Z</option><option value="added">Recently added</option><option value="updated">Recently updated</option>
        </select></label>
      </div>
      <div className="supplier-directory-tools"><p role="status">{matching.length} of {suppliers.length} suppliers</p>
        {filters !== blank && <button type="button" className="row-action" onClick={() => setFilters(blank)}>Clear filters</button>}
      </div>
      <DataTable label="Supplier directory" columns={['Supplier', 'Code', 'Country', 'Supplier type', 'Currency', 'Status']}
        empty={matching.length ? undefined : suppliers.length ? 'No suppliers match these filters.' : 'No suppliers have been added.'}>
        {matching.map(supplier => <tr key={supplier.id}>
          <td><Link className="supplier-link" to={detailPath(supplier.id)}>{supplierName(supplier)}</Link></td>
          <td>{supplier.code}</td><td>{countryName(supplier.country)}<small>{supplierClassification(supplier.country)}</small></td>
          <td>{supplier.type}</td><td>{supplier.currency}</td><td><Status value={supplier.status} /></td>
        </tr>)}
      </DataTable>
    </section>
  </>
}

function useSupplier() {
  const { supplierId } = useParams()
  return useSuppliers().find(supplier => supplier.id === supplierId)
}

function ProfileEditor({ edit, save }: { edit?: boolean; save: (command: SupplierCommand) => ReturnType<typeof applySupplierCommand> }) {
  const supplier = useSupplier()
  const navigate = useNavigate()
  const back = supplier ? detailPath(supplier.id) : indexPath
  if (edit && !supplier) return <MissingSupplier />
  return <>
    <PageHeading title={edit ? 'Edit supplier' : 'Add supplier'} description={supplier ? supplierName(supplier) : 'New fictional suppliers start Under Review.'}>
      <Link className="row-action" to={back}>Back</Link>
    </PageHeading>
    <section className="panel data-panel">
      <SupplierProfileForm key={supplier?.id ?? 'new'} initial={supplier} back={back} save={fields => {
        const result = save(supplier ? { type: 'profile', id: supplier.id, fields } : { type: 'create', fields })
        if (!result.ok) return result.message
        navigate(detailPath(result.id))
      }} />
    </section>
  </>
}

function ProfileRoute({ save }: { save: SupplierSave }) {
  const supplier = useSupplier()
  const { products } = useAdmin()
  return supplier ? <SupplierDetail key={supplier.id} supplier={supplier} save={save} products={products} /> : <MissingSupplier />
}

function MissingSupplier() {
  return <>
    <PageHeading title="Supplier unavailable" description="Check the profile reference or return to the directory." />
    <div className="panel data-panel"><p role="alert">This fictional supplier profile could not be found.</p>
      <Link className="row-action" to={indexPath}>Back to supplier directory</Link></div>
  </>
}
