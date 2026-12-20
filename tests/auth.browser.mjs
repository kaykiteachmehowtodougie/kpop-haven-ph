import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { manilaToday, shiftDay } from '../src/admin/metrics.ts'

const origin = process.env.KPH_TEST_ORIGIN ?? 'http://localhost:5173'
const apiOrigin = origin
const testKey = 'sb_publishable_browser_fixture'
const testPassword = 'fixture-only-password'
const chromePath = process.env.KPH_CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const screenshots = process.env.KPH_SCREENSHOTS_DIR ?? 'docs/screenshots/phase-6'
const profile = await mkdtemp(join(tmpdir(), 'kph-phase6-chrome-'))

let vite
let interceptionError
let chrome
let socket
const timeout = setTimeout(() => {
  console.error('Auth browser suite exceeded its time limit.')
  socket?.close()
  chrome?.kill()
  void vite?.close()
  process.exit(1)
}, 180_000)

const people = {
  a: { id: 'de100000-0000-4000-8000-000000000001', role: 'customer', display: 'Browser Customer A', phone: '09170000001', artist: '' },
  b: { id: 'de100000-0000-4000-8000-000000000002', role: 'customer', display: 'Browser Customer B', phone: '09170000002', artist: '' },
  admin: { id: 'de100000-0000-4000-8000-000000000003', role: 'admin' },
  staff: { id: 'de100000-0000-4000-8000-000000000004', role: 'staff', branches: ['bacolod'] },
  disabled: { id: 'de100000-0000-4000-8000-000000000005', role: 'restricted' },
  pending: { id: 'de100000-0000-4000-8000-000000000006', role: 'unverified' },
}
const visits = []
const savedAddresses = new Map()
const customerBags = new Map()
const checkoutOrders = new Map()
const activeTokens = new Map()
let applicationEnvironment = 'development'
let orderingEnabled = true
let failBagWriteOnce = false
let failBranchActivityOnce = false
let failAdjustmentOnce = false
let lowFlags = []
let rejectedAdjustmentKey
let failProofReviewOnce = false
let delayNextSalesRead = false
const directoryCustomers = [
  { id: people.a.id, display_name: people.a.display, email: 'directory-a@example.invalid', order_count: 1, lifetime_net_centavos: 8755 },
  { id: people.b.id, display_name: people.b.display, email: 'directory-b@example.invalid', order_count: 0, lifetime_net_centavos: 0 },
]
let failDirectoryOnce = false
let directoryEnvironment = 'development'
const workspaceVouchers = [{
  id: 'de100000-0000-4000-8700-000000000001', code: 'CHROME-EXPIRED', kind: 'fixed', amount: 1000,
  minimum_centavos: 0, starts_at: '2000-01-01T00:00:00Z', expires_at: '2000-01-02T00:00:00Z',
  enabled: true, maximum_uses: 3, per_customer_uses: null, category_ids: [], reserved: 0, redeemed: 1, released: 0,
}]
let failVoucherListOnce = false
let expectingRecovery = false
let signupFlow
let recoveryFlow
let addressSequence = 0

const catalogBranches = [
  { id: '351f8dc8-724e-4bc2-9a92-000000000001', code: 'bacolod' },
  { id: '351f8dc8-724e-4bc2-9a92-000000000002', code: 'talisay' },
  { id: '351f8dc8-724e-4bc2-9a92-000000000003', code: 'silay' },
]
const category = { id: 'de100000-0000-4000-8200-000000000001', slug: 'albums', name: 'Albums', display_only: false }
const listingId = 'de100000-0000-4000-8200-000000000002'
const firstVariant = 'de100000-0000-4000-8200-000000000003'
const secondVariant = 'de100000-0000-4000-8200-000000000004'
const catalogProducts = [{
  id: listingId, name: 'Fictional Chrome Album', category_id: category.id, artist: 'Fictional Artist', supplier: 'Fixture Supplier',
  description: 'Chrome fixture', featured: true, published: true, archived: false, image: '/storefront/reference-1.jpg',
  variants: [
    { id: firstVariant, label: 'First version', sku: 'DEV-CHROME-A', price_centavos: 123456, is_default: true, sellable: true },
    { id: secondVariant, label: 'Second version', sku: 'DEV-CHROME-B', price_centavos: 99000, is_default: false, sellable: true },
  ],
}]
const quantities = [{ product_id: listingId, variant_id: firstVariant, branch_id: catalogBranches[0].id, on_hand: 3, reserved: 1, available: 2 }]
const movements = []
const reportDay = manilaToday()
const collectionDay = shiftDay(reportDay, -1)
const reportAmounts = { gross_merchandise: 0, discounts: 0, shipping: 0, collections: 0, late_receipts: 0, refunds: 0, net_collections: 0 }
const reportEvents = [
  { ...reportAmounts, id: 'refund', day: reportDay, occurred_at: `${reportDay}T00:00:00+08:00`, kind: 'refund', method: 'gcash',
    reference: 'FIXTURE-REFUND', branch: 'Talisay', customer: 'Unlinked walk-in', fulfillment: 'cancelled', refunds: 2055, net_collections: -2055 },
  { ...reportAmounts, id: 'collection', day: collectionDay, occurred_at: `${collectionDay}T15:00:00+08:00`, kind: 'cash_settled', method: 'cash_pickup',
    reference: 'FIXTURE-SETTLED', branch: 'Bacolod', customer: 'Browser Customer A', fulfillment: 'completed', items: '1 × Fictional Chrome Album',
    gross_merchandise: 10000, discounts: 1000, collections: 9000, net_collections: 9000 },
]

const employees = []
function reportResponse(path, fields, person) {
  const route = path.split('/').at(-1)
  if (!['read_business_report', 'read_sales_report_activity', 'read_best_sellers', 'read_inventory_report_stock'].includes(route)) return
  assert.equal(person?.role, 'admin')
  const branch = catalogBranches.find((entry) => entry.id === fields.p_branch)
  const events = reportEvents.filter((row) => (!branch || row.branch.toLowerCase() === branch.code) &&
    (!fields.p_from || row.day >= fields.p_from) && (!fields.p_to || row.day <= fields.p_to))
  const totals = { ...reportAmounts, settled_orders: 0 }
  for (const row of events) {
    for (const key of Object.keys(reportAmounts)) totals[key] += row[key]
    if (row.collections) totals.settled_orders++
  }
  const environment = 'development'
  if (route === 'read_sales_report_activity') return [200, fields.p_before_id ? [] : events]
  if (route === 'read_best_sellers') {
    const sold = { product: 'Fictional Chrome Album', variant: 'First version', sku: 'DEV-CHROME-A', fulfilled_units: 1, gross_merchandise: 10000 }
    return [200, { environment, products: [sold], variants: [sold], artists: [{ ...sold, artist: 'Fictional Artist' }],
      restocks: [{ ...sold, restocked_units: 1 }] }]
  }
  if (route === 'read_inventory_report_stock') return [200, { environment, low_stock_threshold: 5,
    rows: quantities.filter((row) => !branch || row.branch_id === branch.id).map((row) => {
      const variant = catalogProducts[0].variants.find((entry) => entry.id === row.variant_id)
      const code = catalogBranches.find((entry) => entry.id === row.branch_id).code
      return { ...row, branch: code[0].toUpperCase() + code.slice(1), product: catalogProducts[0].name, artist: catalogProducts[0].artist,
        category: 'Albums', supplier: catalogProducts[0].supplier, variant: variant.label, sku: variant.sku,
        price_centavos: variant.price_centavos, counts_for_low_stock: true }
    }) }]
  if (fields.p_kind === 'overview') return [200, { environment, totals, period_orders: { orders_placed: 2, linked_customers: 1 },
    recent: [], trend: events.map((row) => ({ bucket: row.day, net_collections: row.net_collections })) }]
  if (fields.p_kind === 'customers') return [200, { environment, totals, buyers: events.map((row) => ({ ...row,
    customer: row.customer === 'Unlinked walk-in' ? 'Unlinked walk-ins' : row.customer, email: null,
    settled_orders: row.collections ? 1 : 0,
  })) }]
  return [200, { environment, totals, breakdown: events.flatMap((row) => [
    { ...row, settled_orders: row.collections ? 1 : 0, method: null, by_branch: 1 }, { ...row, by_branch: 0 },
  ]) }]
}

const uploads = new Set()
const stagedImages = new Set()
const galleryImages = [{ id: 'de100000-0000-4000-8200-000000000005', product_id: listingId, variant_id: null,
  asset_path: '/storefront/reference-1.jpg', alt: 'Fictional Chrome Album', sort_order: 0 }]
let failPublicCatalogOnce = false
let failNotices = false
let failWorkspaceOnce = false
let failAccessOnce = false
let failGallerySaveOnce = false
const pngFixture = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='

function catalogResponse(path, fields, person) {
  if (path.endsWith('/review_storefront_bag')) {
    return [200, fields.p_lines.map((line) => {
      const item = catalogProducts.find((product) => product.published && !product.archived && product.variants.some((variant) => variant.id === line.variantId))
      const variant = item?.variants.find((entry) => entry.id === line.variantId)
      const available = Math.max(0, ...quantities.filter((row) => row.variant_id === line.variantId).map((row) => row.available))
      return { variant_id: line.variantId, price_centavos: variant?.price_centavos ?? null,
        availability: variant ? available >= line.quantity ? 'available' : available > 0 ? 'insufficient' : 'sold_out' : 'unavailable' }
    })]
  }
  if (path.endsWith('/read_storefront_catalog')) {
    if (failPublicCatalogOnce) {
      return [503, { message: 'Fixture network error' }]
    }
    return [200, catalogProducts.filter((item) => item.published && !item.archived).flatMap((item) => item.variants.map((variant) => ({
      product_id: item.id, slug: 'product-' + item.id, name: item.name, category: category.slug,
      description: item.description, artist: item.artist, featured: item.featured, display_only: false,
      variant_id: variant.id, label: variant.label, sku: variant.sku, is_default: variant.is_default, price_centavos: variant.price_centavos,
      in_stock: quantities.some((row) => row.variant_id === variant.id && row.available > 0),
      images: galleryImages.filter((image) => image.product_id === item.id && (!image.variant_id || image.variant_id === variant.id))
        .sort((a, b) => Number(Boolean(a.variant_id)) - Number(Boolean(b.variant_id)) || a.sort_order - b.sort_order)
        .map((image) => ({ id: image.id, path: image.asset_path, alt: image.alt, variant_id: image.variant_id })),
    })))]
  }
  if (path.startsWith('/storage/v1/object/sign/catalog-images')) {
    if (fields.paths) return [200, fields.paths.map((item) => ({ path: item, signedURL: '/object/sign/catalog-images/' + item + '?token=fixture' }))]
    return [200, {}]
  }
  if (path.startsWith('/storage/v1/object/catalog-images/')) {
    assert.equal(person?.role, 'admin')
    const key = path.slice('/storage/v1/object/catalog-images/'.length)
    assert.ok(stagedImages.has(key))
    uploads.add(key)
    return [200, { Key: 'catalog-images/' + key }]
  }
  if (path.endsWith('/product_images')) return [200, person?.role === 'admin' ? galleryImages : []]
  if (path.endsWith('/stage_catalog_images')) {
    assert.equal(person?.role, 'admin')
    fields.p_paths.forEach((path) => stagedImages.add(path))
    return [204]
  }
  if (path.endsWith('/claim_catalog_image_cleanup')) return [200, []]
  const branches = person?.role === 'admin' ? catalogBranches : catalogBranches.filter((item) => person?.branches?.includes(item.code))
  if (path.endsWith('/read_catalog_workspace')) {
    if (failWorkspaceOnce) {
      failWorkspaceOnce = false
      return [503, { message: 'Fixture workspace connection failed' }]
    }
    if (!branches.length) return [403, { code: '42501', message: 'Catalog workspace access denied' }]
    return [200, { categories: [category], branches, products: catalogProducts,
      stock: quantities.filter((row) => branches.some((branch) => branch.id === row.branch_id)) }]
  }
  if (path.endsWith('/read_low_stock_flags')) return [200, lowFlags]
  if (path.endsWith('/set_low_stock_flag')) {
    lowFlags = fields.p_flagged ? [{ branch_id: fields.p_branch, variant_id: fields.p_variant, flagged_at: '2026-12-11T15:00:00Z' }] : []
    return [204]
  }
  if (path.endsWith('/adjust_inventory')) {
    if (fields.p_delta > 0) lowFlags = []
    assert.ok(branches.some((branch) => branch.id === fields.p_branch_id))
    const row = quantities.find((item) => item.variant_id === fields.p_variant_id && item.branch_id === fields.p_branch_id)
    assert.ok(fields.p_operation_key)
    if (failAdjustmentOnce) {
      failAdjustmentOnce = false
      rejectedAdjustmentKey = fields.p_operation_key
      return [503, { message: 'Fixture stock request failed' }]
    }
    if (rejectedAdjustmentKey) {
      assert.equal(fields.p_operation_key, rejectedAdjustmentKey)
      rejectedAdjustmentKey = undefined
    }
    row.on_hand += fields.p_delta
    row.available = row.on_hand - row.reserved
    movements.push({ id: fields.p_operation_key, created_at: '2026-12-11T15:00:00Z', reason: fields.p_reason,
      on_hand_delta: fields.p_delta, reserved_delta: 0 })
    return [200, fields.p_operation_key]
  }
  if (path.endsWith('/read_inventory_history')) {
    assert.ok(branches.some((branch) => branch.id === fields.p_branch))
    return [200, movements]
  }
  if (path.endsWith('/read_inventory_report_movements')) {
    assert.equal(person?.role, 'admin')
    if (fields.p_branch && fields.p_branch !== catalogBranches[0].id || fields.p_from && fields.p_from > '2026-12-11') return [200, []]
    return [200, movements.map(({ id, created_at, on_hand_delta, reserved_delta }) => ({ id, created_at, on_hand_delta, reserved_delta,
      branch: 'Bacolod', product: catalogProducts[0].name, variant: 'First version', sku: 'DEV-CHROME-A', movement: 'Inventory adjustment' }))]
  }
  if (path.endsWith('/save_catalog_listing_gallery')) {
    if (failGallerySaveOnce) {
      failGallerySaveOnce = false
      return [503, { message: 'Fixture storage save response failed' }]
    }
    assert.equal(person?.role, 'admin')
    const current = catalogProducts.find((item) => item.id === fields.p_id)
    const next = { id: fields.p_id, name: fields.p_name, category_id: fields.p_category, artist: fields.p_artist,
      supplier: fields.p_supplier, description: fields.p_description, featured: fields.p_featured,
      variants: fields.p_variants, published: current?.published ?? false, archived: false, image: current?.image }
    assert.ok(fields.p_gallery.every((image) => !image.asset_path.startsWith('storage:') || uploads.has(image.asset_path.slice(8))))
    const remaining = galleryImages.filter((image) => image.product_id !== fields.p_id)
    galleryImages.splice(0, galleryImages.length, ...remaining, ...fields.p_gallery.map((image) => ({ ...image, product_id: fields.p_id })))
    next.image = fields.p_gallery.find((image) => image.variant_id === null && image.sort_order === 0)?.asset_path
    if (current) Object.assign(current, next)
    else catalogProducts.push(next)
    return [200, next.id]
  }
  if (path.endsWith('/set_catalog_publication') || path.endsWith('/archive_catalog_product')) {
    assert.equal(person?.role, 'admin')
    const product = catalogProducts.find((item) => item.id === (fields.p_id ?? fields.p_product))
    if ('p_published' in fields) product.published = fields.p_published
    else {
      assert.ok(fields.p_reason)
      product.archived = true
      product.published = false
    }
    return [204]
  }
}

function personEmail(key) {
  return key + '@browser.example.invalid'
}

function user(key, confirmed = true) {
  return {
    id: people[key]?.id ?? 'de100000-0000-4000-8000-000000000010',
    aud: 'authenticated', role: 'authenticated', email: personEmail(key),
    email_confirmed_at: confirmed ? '2026-01-01T00:00:00Z' : undefined,
    app_metadata: {}, user_metadata: { role: 'admin' }, created_at: '2026-01-01T00:00:00Z',
  }
}

function signedIn(key) {
  const row = user(key)
  const expires = Math.floor(Date.now() / 1000) + 3600
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = encode({ alg: 'HS256' }) + '.' + encode({ sub: row.id, exp: expires }) + '.mock'
  activeTokens.set(token, key)
  return { user: row, access_token: token, refresh_token: 'mock-refresh-' + key, token_type: 'bearer', expires_in: 3600, expires_at: expires }
}

function mock(request) {
  const url = new URL(request.url)
  const headers = Object.fromEntries(Object.entries(request.headers).map(([key, value]) => [key.toLowerCase(), value]))
  if (request.method === 'OPTIONS') return [204]
  if (request.method === 'GET' && url.pathname.startsWith('/storage/v1/object/sign/catalog-images/') &&
    url.searchParams.get('token') === 'fixture') return [200, {}]
  assert.ok(headers.apikey === testKey, `Expected the fixture API key for ${request.method} ${url.pathname}.`)
  const binaryUpload = ['/storage/v1/object/catalog-images/', '/storage/v1/object/payment-proofs/']
    .some((prefix) => url.pathname.startsWith(prefix))
  const fields = request.postData && !binaryUpload ? JSON.parse(request.postData) : {}
  const key = activeTokens.get(headers.authorization?.replace(/^Bearer /, ''))
  const person = people[key]
  const path = url.pathname
  visits.push(request.method + ' ' + path)
  if (path.endsWith('/read_application_environment')) return [200, applicationEnvironment]

  if (path === '/auth/v1/settings') return [200, { mailer_autoconfirm: false, disable_signup: false, external: { email: true } }]
  if (path.endsWith('/read_staff_accounts')) return [200, { branches: [{ code: 'bacolod', name: 'Bacolod' }], staff: employees }]
  if (path.endsWith('/create_employee')) {
    employees.push({ user_id: 'employee-id', name: fields.p_name, email: fields.p_email, active: true, branches: fields.p_branches })
    return [204]
  }
  if (path.endsWith('/reset_staff_password')) return [204]
  if (path === '/auth/v1/signup') {
    assert.ok(fields.code_challenge)
    assert.equal(fields.data.role, undefined)
    const redirect = new URL(url.searchParams.get('redirect_to'))
    assert.equal(redirect.origin + redirect.pathname, origin + '/auth/callback')
    signupFlow = redirect.searchParams.get('sb_flow_id')
    return [200, user('new', false)]
  }
  if (path === '/auth/v1/resend') {
    const redirect = new URL(url.searchParams.get('redirect_to'))
    assert.equal(redirect.origin + redirect.pathname, origin + '/auth/callback')
    return [200, {}]
  }
  if (path === '/auth/v1/recover') {
    assert.ok(fields.code_challenge)
    expectingRecovery = true
    const redirect = new URL(url.searchParams.get('redirect_to'))
    assert.equal(redirect.origin + redirect.pathname, origin + '/auth/callback')
    recoveryFlow = redirect.searchParams.get('sb_flow_id')
    return [200, {}]
  }
  if (path === '/auth/v1/token') {
    const grant = url.searchParams.get('grant_type')
    if (grant === 'pkce' && fields.auth_code === 'browser-signup-code' && fields.code_verifier) {
      return [200, signedIn('a')]
    }
    if (grant === 'pkce' && fields.auth_code === 'browser-recovery-code' && expectingRecovery && fields.code_verifier) {
      return [200, signedIn('b')]
    }
    if (grant === 'pkce') return [400, { code: 'flow_state_not_found', message: 'Invalid flow' }]
    if (grant === 'refresh_token') return [400, { code: 'refresh_token_not_found', message: 'Invalid refresh token' }]
    const name = fields.email?.split('@')[0]
    if (name === 'pending') return [400, { code: 'email_not_confirmed', message: 'Email not confirmed' }]
    if (fields.password !== testPassword || !people[name]) {
      return [400, { code: 'invalid_credentials', message: 'Invalid credentials' }]
    }
    return [200, signedIn(name)]
  }
  if (path === '/auth/v1/user' && request.method === 'PUT') {
    assert.ok(key && expectingRecovery && fields.password)
    return [200, user(key)]
  }
  if (path === '/auth/v1/logout') return [204]
  const report = reportResponse(path, fields, person)
  if (report) return report
  if (path.endsWith('/read_customer_directory')) {
    assert.equal(person?.role, 'admin')
    if (failDirectoryOnce) {
      failDirectoryOnce = false
      return [503, { message: 'Fictional directory failure' }]
    }
    const query = fields.p_query.trim().toLowerCase()
    const matches = directoryCustomers.filter((customer) => [customer.display_name, customer.email].some((text) => text.toLowerCase().includes(query)) &&
      (fields.p_activity === 'all' || (fields.p_activity === 'has_orders') === (customer.order_count > 0)))
    return [200, { environment: directoryEnvironment, total: matches.length,
      customers: matches.slice(fields.p_offset, fields.p_offset + fields.p_limit) }]
  }
  if (path.endsWith('/read_customer_management_detail')) {
    assert.equal(person?.role, 'admin')
    const row = directoryCustomers.find((customer) => customer.id === fields.p_customer)
    if (!row) return [200, null]
    const orders = row.order_count ? [{ id: 'de100000-0000-4000-8600-000000000099', reference: 'DIRECTORY-FICTIONAL-1',
      placed_at: '2034-01-02T01:00:00Z', total_centavos: 10000, branch: 'Bacolod', customer: row.display_name,
      items: 'Fictional Chrome Album', fulfillment: 'completed', payment: 'paid', method: 'pickup', units: 1 }] : []
    return [200, { customer: { ...row, favorite_artist: 'Fictional Directory Artist', phone: '00000000000', archived: false },
      order_total: orders.length, orders }]
  }
  if (path.endsWith('/read_voucher_workspace')) {
    assert.equal(person?.role, 'admin')
    if (failVoucherListOnce) {
      failVoucherListOnce = false
      return [503, { message: 'Fictional voucher workspace failure' }]
    }
    const query = fields.p_query.trim().toUpperCase()
    const vouchers = workspaceVouchers.map((voucher) => ({ ...voucher,
      status: Date.parse(voucher.expires_at) <= Date.now() ? 'Expired' : !voucher.enabled ? 'Inactive'
        : Date.parse(voucher.starts_at) > Date.now() ? 'Scheduled' : 'Active',
    })).filter((voucher) => voucher.code.includes(query) &&
      (fields.p_status === 'all' || (fields.p_status === 'active') === (voucher.status === 'Active')))
    return [200, { environment: 'development', vouchers: vouchers.slice(fields.p_offset, fields.p_offset + fields.p_limit),
      total: vouchers.length, categories: [{ id: category.id, name: category.name }] }]
  }
  if (path.endsWith('/save_voucher')) {
    assert.equal(person?.role, 'admin')
    assert.ok(Number.isInteger(fields.p_amount) && Number.isInteger(fields.p_minimum))
    if (workspaceVouchers.some((item) => item.code === fields.p_code && item.id !== fields.p_voucher)) return [409, { code: '23505' }]
    const previous = workspaceVouchers.find((item) => item.id === fields.p_voucher)
    const id = previous?.id ?? 'de100000-0000-4000-8700-000000000002'
    const changes = { id, code: fields.p_code, kind: fields.p_kind, amount: fields.p_amount,
      minimum_centavos: fields.p_minimum, starts_at: fields.p_starts, expires_at: fields.p_expires,
      enabled: fields.p_enabled, maximum_uses: fields.p_max, per_customer_uses: fields.p_per_customer, category_ids: fields.p_categories }
    if (previous) Object.assign(previous, changes)
    else workspaceVouchers.push({ ...changes, reserved: 0, redeemed: 0, released: 0 })
    return [200, id]
  }
  if (path.endsWith('/set_voucher_enabled')) {
    assert.equal(person?.role, 'admin')
    const voucher = workspaceVouchers.find((item) => item.id === fields.p_voucher)
    assert.ok(voucher)
    voucher.enabled = fields.p_enabled
    return [200, voucher.id]
  }
  const catalog = catalogResponse(path, fields, person)
  if (catalog) return catalog
  if (!person) return [401, { code: '42501', message: 'Signed-in fixture required' }]
  if (path.endsWith('/read_account_access')) {
    if (failAccessOnce) {
      failAccessOnce = false
      return [503, { message: 'Fixture role connection failed' }]
    }
    return [200, { access_role: person.role, customer_id: person.role === 'customer' ? person.id : null, branch_codes: person.branches ?? [] }]
  }
  const bag = customerBags.get(key) ?? { revision: 0, lines: [] }
  if (path.endsWith('/read_checkout_bag')) {
    assert.equal(person.role, 'customer')
    return [200, bag]
  }
  if (path.endsWith('/write_checkout_bag')) {
    assert.equal(person.role, 'customer')
    assert.equal(fields.p_revision, bag.revision)
    if (failBagWriteOnce) {
      failBagWriteOnce = false
      return [503, { message: 'Fixture bag write failed' }]
    }
    const lines = fields.p_lines.map(({ variantId, quantity }) => ({
      variantId, quantity, productId: listingId, priceAtAdd: variantId === firstVariant ? 123456 : 99000,
    }))
    if (fields.p_merge) {
      for (const line of bag.lines) {
        const existing = lines.find((candidate) => candidate.variantId === line.variantId)
        if (existing) existing.quantity = Math.max(existing.quantity, line.quantity)
        else lines.push(line)
      }
    }
    const next = { revision: bag.revision + 1, lines }
    customerBags.set(key, next)
    return [200, next]
  }
  if (path.endsWith('/read_checkout_options')) {
    return [200, { pickup: [{ id: catalogBranches[0].id, name: 'Bacolod' }], placement_allowed: orderingEnabled,
      environment: applicationEnvironment, recipient: person.display, phone: person.phone }]
  }
  if (path.endsWith('/read_walk_in_availability')) {
    assert.ok(person.role === 'admin' || person.role === 'staff')
    return [200, { environment: applicationEnvironment, placement_allowed: orderingEnabled }]
  }
  if (path.endsWith('/review_checkout')) {
    assert.equal(fields.p_revision, bag.revision)
    assert.equal(fields.p_method, 'pickup')
    if (fields.p_voucher === 'EXPIRED') return [400, { code: '22023', message: 'Voucher is unavailable' }]
    const cart = bag.lines.map((line) => ({
      variant_id: line.variantId, quantity: line.quantity, price_centavos: line.priceAtAdd, name: 'Fictional Chrome Album',
      label: line.variantId === firstVariant ? 'First version' : 'Second version',
    }))
    return [200, { key: 'a'.repeat(32), cart, subtotal: cart.reduce((sum, line) => sum + line.quantity * line.price_centavos, 0),
      branch_name: 'Bacolod', discount: 0, shipping: 0, payment_methods: ['gcash', 'cash_pickup'], voucher_snapshot: null }]
  }
  // The order stays unpaid here so that the proof upload steps below still run.
  if (path.endsWith('/submit_paid_checkout')) assert.equal(fields.p_reference, 'DEVREF123456')
  if (path.endsWith('/submit_checkout') || path.endsWith('/submit_paid_checkout')) {
    if (!orderingEnabled) return [403, { code: '42501', message: 'Ordering is unavailable for this account.' }]
    assert.equal(fields.p_expected, 'a'.repeat(32))
    assert.equal(fields.p_payment, 'gcash')
    assert.equal(fields.p_revision, bag.revision)
    const id = 'de100000-0000-4000-8600-000000000001'
    checkoutOrders.set(key, {
      id, request: fields.p_request, total_centavos: bag.lines.reduce((sum, i) => sum + i.quantity * i.priceAtAdd, 0),
      payment: 'unpaid', fulfillment: 'placed', proofs: [], placed_at: new Date().toISOString(),
    })
    customerBags.set(key, { revision: bag.revision + 1, lines: [] })
    return [200, id]
  }
  if (path.endsWith('/find_checkout_order')) return [200, checkoutOrders.get(key)?.request === fields.p_request ? checkoutOrders.get(key).id : null]
  const visibleOrders = fields.p_workspace
    ? (person.role === 'admin' || person.role === 'staff' ? [...checkoutOrders.values()] : [])
    : [checkoutOrders.get(key)].filter(Boolean)
  const summary = (order) => ({
    id: order.id, reference: 'KPH-FICTIONAL-P8', branch: 'Bacolod', customer: 'Browser Customer A',
    items: 'Fictional Chrome Album', units: 2, payment: order.payment, fulfillment: order.fulfillment,
    method: 'pickup', placed_at: order.placed_at, total_centavos: order.total_centavos,
  })
  if (path.endsWith('/read_order_list')) {
    if (fields.p_workspace && person.role === 'staff' && fields.p_branch) assert.equal(fields.p_branch, catalogBranches[0].id)
    return [200, visibleOrders.map(summary)]
  }
  if (path.endsWith('/read_order_detail')) {
    const order = visibleOrders.find((item) => fields.p_key === item.id || fields.p_key === 'KPH-FICTIONAL-P8')
    if (!order) return [200, null]
    return [200, {
      ...summary(order), payment_method: 'gcash', deadline: new Date(Date.now() + 1800000).toISOString(),
      shipping_centavos: 0, subtotal_centavos: order.total_centavos, discount_centavos: 0,
      contact: { name: 'Browser Customer A' }, destination: {}, shipment: null,
      lines: [{ variant_id: firstVariant, name: 'Fictional Chrome Album', sku: 'DEV-FIRST', variant: 'First version',
        quantity: 1, unit_centavos: 123456 }],
      timeline: [{ id: order.id, fulfillment: order.fulfillment, at: order.placed_at }],
      proofs: person.role === 'staff' ? [] : order.proofs, cancellations: [], claims: [], receipts: [], refunds: [],
    }]
  }
  if (path.endsWith('/branch_operations')) {
    assert.ok(person.role === 'admin' || person.role === 'staff' && fields.p_branch === catalogBranches[0].id)
    if (failBranchActivityOnce) {
      failBranchActivityOnce = false
      return [503, { message: 'Fixture branch activity failed' }]
    }
    return [200, { open_orders: 1, ready_orders: 0, low_stock_products: 1, inventory_retail_centavos: 200000 }]
  }
  if (path.endsWith('/notifications')) return failNotices ? [503, { message: 'Fixture notification failure' }] : [200, []]
  if (path.startsWith('/storage/v1/object/payment-proofs/') && request.method === 'POST' && person.role === 'customer') {
    assert.ok(path.startsWith('/storage/v1/object/payment-proofs/' + person.id + '/'))
    return [200, { Key: path.split('/storage/v1/object/')[1] }]
  }
  if (path.endsWith('/register_payment_proof')) {
    const order = checkoutOrders.get(key)
    assert.equal(fields.p_order, order?.id)
    assert.equal(fields.p_reference, 'DEV-CHROME-PROOF')
    order.proofs.push({ id: 'de100000-0000-4000-9400-000000000001', object_name: fields.p_object,
      submitted_reference: fields.p_reference, submitted_at: order.placed_at, reviewed_at: null, accepted: null })
    order.payment = 'awaiting_verification'
    return [200, order.proofs[0].id]
  }
  if (path.endsWith('/review_payment_proof')) {
    assert.equal(person.role, 'admin')
    const order = checkoutOrders.get('a')
    assert.equal(fields.p_proof, order.proofs[0].id)
    assert.equal(fields.p_received, order.total_centavos)
    assert.equal(fields.p_reference, 'DEV-CHROME-PROOF')
    if (failProofReviewOnce) {
      failProofReviewOnce = false
      return [503, { message: 'Fixture payment review failed' }]
    }
    order.proofs[0].accepted = true
    order.proofs[0].reviewed_at = order.placed_at
    order.payment = 'paid'
    return [204]
  }
  if (path.endsWith('/orders')) {
    const fixture = checkoutOrders.get(key)
    return fixture && url.searchParams.get('id') === 'eq.' + fixture.id
      ? [200, { reference: 'KPH-FICTIONAL-P8', payment: 'unpaid', method: 'pickup', fulfillment: 'placed', total_centavos: fixture.total_centavos }]
      : [200, null]
  }
  if (path.endsWith('/customers')) {
    assert.equal(url.searchParams.get('id'), 'eq.' + person.id)
    return [200, { display_name: person.display, email: personEmail(key), phone: person.phone, favorite_artist: person.artist }]
  }
  if (path.endsWith('/update_customer_profile')) {
    person.display = fields.p_name
    person.artist = fields.p_favorite_artist
    return [200, person.id]
  }
  const addresses = savedAddresses.get(key) ?? []
  if (path.endsWith('/customer_addresses')) {
    assert.equal(url.searchParams.get('customer_id'), 'eq.' + person.id)
    return [200, addresses]
  }
  if (path.endsWith('/read_delivery_areas')) return [200, [{ city: 'Fixture City', province: 'Fixture Province', postalCode: '1100' }]]
  if (path.endsWith('/save_customer_address')) {
    const editing = addresses.find((row) => row.id === fields.p_address)
    const id = editing?.id ?? 'de100000-0000-4000-8100-' + String(++addressSequence).padStart(12, '0')
    const next = { id, label: fields.p_label, address: fields.p_fields, is_default: editing?.is_default ?? addresses.length === 0 }
    savedAddresses.set(key, [...addresses.filter((row) => row.id !== id), next])
    return [200, id]
  }
  if (path.endsWith('/set_default_customer_address')) {
    savedAddresses.set(key, addresses.map((row) => ({ ...row, is_default: row.id === fields.p_address })))
    return [204]
  }
  if (path.endsWith('/remove_customer_address')) {
    const removedDefault = addresses.some((row) => row.id === fields.p_address && row.is_default)
    savedAddresses.set(key, addresses.filter((row) => row.id !== fields.p_address)
      .map((row, index) => removedDefault ? { ...row, is_default: index === 0 } : row))
    return [204]
  }
  throw new Error('Unexpected mocked endpoint ' + path)
}

try {
  vite = await createServer({
    configFile: false,
    envDir: false,
    cacheDir: 'supabase/.temp/connected-auth-test-vite',
    server: { host: 'localhost', port: Number(new URL(origin).port), strictPort: true },
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(apiOrigin),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(testKey),
    },
    plugins: [react(), {
      name: 'connected-browser-fixtures',
      enforce: 'pre',
      configureServer(server) {
        server.middlewares.use(async (request, response, next) => {
          if (!/^\/(?:auth|rest|storage)\/v1(?:\/|\?|$)/.test(request.url)) return next()
          try {
            const chunks = []
            for await (const chunk of request) chunks.push(chunk)
            const [status, data] = mock({ url: new URL(request.url, apiOrigin).href,
              method: request.method, headers: request.headers, postData: Buffer.concat(chunks).toString() })
            if (delayNextSalesRead && request.url.startsWith('/rest/v1/rpc/read_sales_report_activity')) {
              delayNextSalesRead = false
              await pause(1500)
            }
            response.writeHead(status, { 'Content-Type': 'application/json', 'X-Supabase-API-Version': '2024-01-01' })
            response.end(data === undefined ? undefined : JSON.stringify(data))
          } catch (error) {
            interceptionError = error
            response.writeHead(500, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ message: 'Fixture browser endpoint failed' }))
          }
        })
      },
    }],
  })
  await vite.listen()
  chrome = spawn(chromePath, [
    '--headless=new', '--disable-gpu', '--disable-background-networking', '--hide-scrollbars',
    '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] })
  let port
  for (let attempt = 0; !port && attempt < 120; attempt++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\s/)[0] }
    catch { await pause(100) }
  }
  assert.ok(port, 'Chrome DevTools port unavailable')
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })

  let id = 0
  const pending = new Map()
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Fetch.requestPaused') {
      const { requestId, request } = message.params
      // Street lookup is answered from a fixture; every other outside request stays blocked.
      const reply = request.url.startsWith('https://photon.komoot.io/api/')
        ? call('Fetch.fulfillRequest', { requestId, responseCode: 200,
          responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Content-Type', value: 'application/json' }],
          body: Buffer.from(JSON.stringify({ features: [{ properties: { type: 'street', name: 'Fixture Street', city: 'Fixture City' } }] })).toString('base64') })
        : call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
      void reply.catch(() => {})
    }
    if (!message.id) return
    const handler = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) handler.reject(new Error(message.error.message))
    else handler.resolve(message.result)
  }
  await call('Page.enable')
  await call('Runtime.enable')
  await call('Fetch.enable', { patterns: [{ urlPattern: 'https://*/*' }] })

  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error('Fixture browser expression failed: ' + expression)
    return result.result.value
  }
  const focusAfterCooldown = (events = 1) => evaluate(`(() => {
    const now = Date.now;
    Date.now = () => now() + 31000;
    try { for (let i = 0; i < ${events}; i++) window.dispatchEvent(new Event('focus')); }
    finally { Date.now = now; }
  })()`)
  async function expect(expression, label = expression) {
    for (let i = 0; i < 100; i++) {
      if (interceptionError) throw interceptionError
      if (await evaluate(expression).catch(() => false)) return
      await pause(90)
    }
    throw new Error(label + ' failed at ' + await evaluate('location.pathname') + ': ' +
      (await evaluate('document.body.innerText')).slice(-750))
  }
  const text = (value) => expect('document.body.innerText.toLowerCase().includes(' + JSON.stringify(value.toLowerCase()) + ')', value)
  const route = (value) => expect('location.pathname === ' + JSON.stringify(value), value)
  async function open(path) {
    await call('Page.navigate', { url: origin + path })
    await expect('!!document.querySelector("#root main")')
  }
  const field = async (selector, value) => {
    await expect('!!document.querySelector(' + JSON.stringify(selector) + ')')
    await evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)});
      field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', {bubbles:true}));
    })()`)
  }
  const payWithMock = async () => {
    await text('Pay with')
    await field('.mock-payment input', 'devref123456')
    await evaluate('document.querySelector(".mock-payment button[type=submit]").click()')
  }
  const button = async (label) => {
    const expression = 'Array.from(document.querySelectorAll("button")).find(b => !b.disabled && (b.getAttribute("aria-label") || b.textContent.trim()).startsWith(' + JSON.stringify(label) + '))'
    await expect('!!' + expression, label)
    await evaluate('(' + expression + ').click()')
  }
  async function login(key, password = testPassword) {
    await field('input[type=email]', personEmail(key))
    await field('input[name=password]', password)
    await button('Sign in')
  }
  async function addressAction(label, action) {
    const target = `[...document.querySelectorAll('.address-book article')]
      .find(row => row.textContent.toLowerCase().includes(${JSON.stringify(label.toLowerCase())}))
      ?.querySelectorAll('button')`
    const control = `[...((${target}) ?? [])].find(button => !button.disabled && button.textContent.trim() === ${JSON.stringify(action)})`
    await expect('!!' + control, label + ' ' + action)
    await evaluate('(' + control + ').click()')
  }
  const viewport = (width, height = 900) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  async function screenshot(name) {
    await evaluate('document.fonts.ready.then(() => scrollTo(0,0))')
    const { cssContentSize } = await call('Page.getLayoutMetrics')
    const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 } })
    await writeFile(join(screenshots, name + '.png'), Buffer.from(data, 'base64'))
  }

  await mkdir(screenshots, { recursive: true })
  await viewport(1440)
  applicationEnvironment = 'development'
  await open('/account/profile')
  await route('/login')
  await text('Customer login')
  await screenshot('customer-login-desktop')
  await viewport(390)
  await screenshot('customer-login-mobile')
  await viewport(1440)
  await login('a', 'wrong-fixture-password')
  await text('Unable to sign in')
  await login('pending')
  await text('Verify your email before signing in')

  await open('/register')
  await viewport(390)
  await text('Create account')
  await screenshot('customer-register-mobile')
  await expect('document.documentElement.scrollWidth === innerWidth')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await expect('document.activeElement !== document.body')
  await field('input[name=name]', 'Development Test Fan')
  await field('input[name=email]', 'new@browser.example.invalid')
  await field('input[name=phone]', '+63 917-000-0003 99')
  await expect('document.querySelector("input[name=phone]").value === "09170000003"')
  await field('input[name=password]', testPassword)
  await field('input[name=confirmation]', 'another-fixture-password')
  await button('Create account')
  await text('The passwords do not match')
  await field('input[name=password]', testPassword)
  await field('input[name=confirmation]', testPassword)
  await button('Create account')
  await text('verify your email before signing in')
  await expect('location.pathname === "/register"')
  await open('/auth/callback?code=browser-signup-code' + (signupFlow ? '&sb_flow_id=' + signupFlow : ''))
  await route('/account')
  await button('Sign out')
  await route('/login')

  await viewport(1440)
  await open('/')
  await text('Fictional Chrome Album')
  await text('Newsletter sign-up is currently unavailable')
  await expect(`!document.querySelector('form.subscribe') && !/DEMO · FREE SHIPPING|Quezon City|Demo storefront/.test(document.body.innerText)`)
  await open('/help?topic=returns')
  await text('Full returns, refund and cancellation terms are currently unavailable')
  await expect(`!document.body.innerText.includes('non-refundable') && !!document.querySelector('.help-layout a[href="/track-order"]')`)
  await expect(`!document.querySelector('a[href="/help/inquiry"], a[href="/account/support"]')`, 'Connected Help excludes fictional ticket entry points')
  await open('/help/inquiry')
  await text('Page not found')
  const catalogPath = apiOrigin + '/rest/v1/rpc/read_storefront_catalog*'
  await call('Network.enable')
  await call('Network.setBlockedURLs', { urls: [catalogPath] })
  await evaluate("sessionStorage.removeItem('kph-catalog')")
  await open('/shop')
  await text('The catalog could not be loaded')
  await call('Network.setBlockedURLs', { urls: [] })
  await button('Retry catalog')
  await text('Fictional Chrome Album')
  failPublicCatalogOnce = true
  await focusAfterCooldown()
  await text('Could not refresh the catalog')
  await text('Fictional Chrome Album')
  await expect(`document.querySelector('button[aria-label^="Quick add"]').disabled`)
  failPublicCatalogOnce = false
  await button('Retry catalog')
  await expect(`!document.querySelector('button[aria-label^="Quick add"]').disabled`)
  await open('/products/' + listingId)
  await text('1,234.56')
  await expect(`!!document.querySelector('.perks a[href="/help"]') && !/Nationwide delivery|sample stock|sample reviews/.test(document.body.innerText)`)
  await button('Second version')
  await text('₱990')
  await expect(`document.querySelector('.buy-row button[disabled]') && document.body.innerText.includes('Currently unavailable')`)
  // Guests can browse but not add to a bag.
  await open('/shop')
  await button('Quick add')
  await route('/login')
  await open('/products/' + listingId)
  await button('Add to bag')
  await route('/login')
  await open('/cart')
  await text('Your bag is waiting')

  await open('/login?next=/account/profile')
  await login('a')
  await route('/account/profile')
  await expect('document.querySelector("input[autocomplete=name]").value === "Browser Customer A"')
  await open('/account/profile')
  await expect('document.querySelector("input[autocomplete=name]").value === "Browser Customer A"')
  await field('input[autocomplete=name]', '')
  await button('Save profile')
  await text('Enter your full name')
  await expect(`document.activeElement.name === 'fullName' && document.activeElement.getAttribute('aria-invalid') === 'true'`)
  await field('input[autocomplete=name]', 'Browser Updated A')
  await button('Save profile')
  await text('Profile saved')
  await open('/account/addresses')
  async function addAddress(label) {
    await button('Add address')
    for (const [placeholder, value] of Object.entries({
      Home: label, 'Full name': 'Browser Address Fixture', '09XXXXXXXXX': '09170000001',
      'House number, street, barangay': 'Fixture Street',
    })) await field('input[placeholder=' + JSON.stringify(placeholder) + ']', value)
    await expect(`!!document.querySelector('.address-form select option[value="Fixture City"]')`)
    await evaluate(`(() => { const select = document.querySelector('.address-form select'); select.value = 'Fixture City'; select.dispatchEvent(new Event('change', { bubbles: true })) })()`)
    await button('Save address')
    await text(label)
  }
  await button('Add address')
  for (const [placeholder, value] of Object.entries({
    Home: 'Unknown', 'Full name': 'Browser Address Fixture', '09XXXXXXXXX': '09170000001', 'House number, street, barangay': 'asdad',
  })) await field('input[placeholder=' + JSON.stringify(placeholder) + ']', value)
  await expect(`!!document.querySelector('.address-form select option[value="Fixture City"]')`)
  await field('.address-form select', 'Fixture City')
  await button('Save address')
  await text('Choose a street from the suggestions')
  await button('Cancel')
  await addAddress('Fixture Home')
  await text('Fixture Home · Default')
  await addAddress('Fixture Office')
  await button('Make default')
  await text('Fixture Office · Default')
  await addressAction('Fixture Office', 'Edit')
  await field('input[placeholder="Home"]', 'Fixture Office Edited')
  await button('Save address')
  await text('Fixture Office Edited · Default')
  await addressAction('Fixture Office Edited', 'Remove')
  await text('Fixture Home · Default')

  await open('/shop')
  await button('Quick add')
  await screenshot('quick-add')
  await button('Add to bag')
  await expect(`!!document.querySelector('.cart-button[aria-label="Shopping bag, 1 items"]')`)
  await open('/cart')
  await text('1 item(s) saved to your account.')
  await open('/products/' + listingId)
  await expect(`!!document.querySelector('.cart-button[aria-label="Shopping bag, 1 items"]')`)
  failBagWriteOnce = true
  await button('Add to bag')
  await text('Could not confirm that change')
  await expect(`!document.querySelector('.success-note') && !document.querySelector('.toast')`)
  await open('/cart')
  await text('1 item(s) saved to your account.')
  await button('Increase First version quantity')
  await text('2 item(s) saved to your account.')
  await open('/cart')
  await text('2 item(s) saved to your account.')
  await button('Decrease First version quantity')
  await text('1 item(s) saved to your account.')
  catalogProducts[0].variants[0].price_centavos = 127500
  await open('/cart')
  await text('Price updated from ₱1,234.56.')
  catalogProducts[0].variants[0].price_centavos = 123456
  quantities[0].available = 0
  await open('/cart')
  await text('Sold out')
  await expect(`!!document.querySelector('.summary button[disabled]')`)
  quantities[0].available = 2
  catalogProducts[0].archived = true
  await open('/cart')
  await text('Unavailable item')
  catalogProducts[0].archived = false
  await open('/checkout')
  await button('Store pickup')
  await field('select', catalogBranches[0].id)
  await field('input[type=tel]', '09170000001')
  await field('section input:not([type])', 'Browser Checkout Fixture')
  await expect('document.querySelector("form[id=connected-checkout] select").value !== ""')
  await field('.checkout-layout > div > section:last-child input', 'EXPIRED')
  await button('Continue to payment')
  await route('/payment')
  await text('Voucher is unavailable')
  await button('Back to checkout')
  await route('/checkout')
  await expect('document.querySelector("select").selectedOptions[0].text === "Bacolod"')
  await field('.checkout-layout > div > section:last-child input', '')
  await button('Continue to payment')
  await route('/payment')
  await text('Bacolod')
  await button('GCash')
  // The server can close ordering after the browser loaded a valid quote.
  orderingEnabled = false
  await button('Place order')
  await payWithMock()
  await text('Ordering is unavailable for this account')
  await text('Ordering is currently unavailable for this account')
  assert.equal(checkoutOrders.size, 0)
  await button('Back to checkout')
  await route('/checkout')
  await text('Ordering is currently unavailable for this account')
  await expect('document.querySelector(\'button[form="connected-checkout"]\').disabled')
  orderingEnabled = true
  await open('/checkout')
  await button('Store pickup')
  await field('select', catalogBranches[0].id)
  await expect('!document.querySelector(\'button[form="connected-checkout"]\').disabled')
  await button('Continue to payment')
  await route('/payment')
  await text('Bacolod')
  await button('Place order')
  await payWithMock()
  await text('KPH-FICTIONAL-P8')
  await route('/order-confirmation')
  const placedOrder = checkoutOrders.get('a')
  failNotices = true
  await open('/account')
  await text('Could not load order updates')
  await text('KPH-FICTIONAL-P8')
  assert.ok(await evaluate(`!!document.querySelector('a[aria-label="Track order KPH-FICTIONAL-P8"]')`))
  const orderListReads = visits.filter((request) => request.endsWith('/read_order_list')).length
  failNotices = false
  await button('Retry updates')
  await text('No order updates yet')
  assert.equal(visits.filter((request) => request.endsWith('/read_order_list')).length, orderListReads)
  await open('/account/orders')
  await text('KPH-FICTIONAL-P8')
  await open('/track-order?order=' + placedOrder.id)
  await text('Upload a screenshot of your payment')
  await expect('document.documentElement.scrollWidth === innerWidth', 'Customer order fits viewport')
  await field('.profile-form input[name=reference]', 'DEV-CHROME-PROOF')
  await evaluate(`(() => {
    const input = document.querySelector('input[type=file]');
    const transfer = new DataTransfer();
    transfer.items.add(new File(['fixture-only'], 'receipt.pdf', {type:'application/pdf'}));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  })()`)
  await button('Submit payment proof')
  await text('Payment proof is awaiting administrator review')
  const catalogBeforeWorkspace = visits.filter((request) => request.endsWith('/read_catalog_workspace')).length
  // The customer's sign-in does not carry into the staff portal.
  await open('/admin/orders')
  await route('/admin/login')
  await login('a')
  await text('This account does not have workspace access')
  await open('/admin/orders')
  await text('This account does not have access to this area')
  await open('/admin/customers')
  await text('This account does not have access to this area')
  assert.ok(!visits.some((request) => request.endsWith('/read_customer_directory')), 'A customer session cannot request the directory')
  for (const path of ['/admin/suppliers', '/admin/purchase-orders', '/admin/supplier-payments', '/admin/supplier-performance', '/admin/landed-cost', '/admin/preorders', '/admin/preorder-fulfillment']) {
    await open(path)
    await text('This account does not have access to this area')
    await expect(`!document.querySelector('.app-shell, .performance-workspace, .payables-workspace')`)
  }
  await open('/admin/orders')
  await text('This account does not have access to this area')
  await button('Sign out')
  await route('/admin/login')
  // Signing out of the staff portal leaves the customer signed in.
  await open('/account/orders')
  await text('KPH-FICTIONAL-P8')
  await open('/admin/supplier-payments')
  await route('/admin/login')
  await expect(`new URLSearchParams(location.search).get('next') === '/admin' && !document.querySelector('.app-shell')`,
    'Guest is redirected to sign-in with the safe workspace fallback')
  await open('/admin/orders')
  await route('/admin/login')
  await screenshot('workspace-login-desktop')
  await viewport(390)
  await screenshot('workspace-login-mobile')
  await login('disabled')
  await text('This account does not have workspace access')
  assert.equal(visits.filter((request) => request.endsWith('/read_catalog_workspace')).length, catalogBeforeWorkspace,
    'Signed-out, customer and restricted sessions do not start workspace catalog requests')
  await button('Sign out')
  await login('staff')
  await route('/admin/orders')
  await expect(`![...document.querySelectorAll('button')].some(b => b.textContent.includes('New order'))`)
  await expect(`!document.querySelector('select[aria-label="Preview role"]')`)
  await button('Open admin menu')
  await text('Store staff')
  await text('Supabase sign-in')
  await text('Connected catalog')
  await expect('!document.querySelector(\'nav a[href="/admin/customers"]\')')
  await open('/admin/customers')
  await text('Administrator access required')
  assert.ok(!visits.some((request) => request.endsWith('/read_customer_directory')), 'Staff cannot start a customer directory RPC')
  await open('/admin/vouchers')
  await text('Administrator access required')
  assert.ok(!visits.some((request) => request.endsWith('/read_voucher_workspace')), 'Staff cannot start a voucher workspace RPC')
  await expect(`document.querySelector('.role-pill')?.textContent === 'Staff'`)
  await expect(`!document.querySelector('.sidebar-bottom').textContent.includes('Demo Staff')`)
  failBranchActivityOnce = true
  await open('/admin')
  await text('Could not load branch activity')
  await text('KPH-FICTIONAL-P8')
  const listReadsBeforeRetry = visits.filter((request) => request.endsWith('/read_order_list')).length
  await button('Retry activity')
  await expect(`document.querySelector('.staff-stats h2')?.textContent === '1'`)
  assert.equal(visits.filter((request) => request.endsWith('/read_order_list')).length, listReadsBeforeRetry)
  await field('select[aria-label="Overview branch"]', 'Bacolod')
  await expect(`document.querySelector('a[href="/admin/orders?branch=${catalogBranches[0].id}"]')?.textContent === 'View all orders'`)
  await text('KPH-FICTIONAL-P8')
  const beforeDeniedBranch = visits.filter((request) => request.endsWith('/read_order_list')).length
  await open('/admin/orders?branch=' + catalogBranches[1].id)
  await text('Select an available branch to load orders')
  assert.equal(visits.filter((request) => request.endsWith('/read_order_list')).length, beforeDeniedBranch)
  await open('/admin/orders?order=' + placedOrder.id)
  await text('Awaiting verification')
  await expect(`![...document.querySelectorAll('button')].some(b => b.textContent.includes('Approve electronic payment'))`)
  await open('/admin/inventory')
  await viewport(320, 568)
  await expect(`Array.from(document.querySelector('.branch-filter select').options).map(o => o.value).join(',') === 'Bacolod'`)
  await expect('document.documentElement.scrollWidth <= innerWidth', 'Connected staff inventory fits small mobile')
  await screenshot('staff-inventory-mobile-320')
  await viewport(390)
  await text('In stock')
  await text('3 on hand · 1 reserved · 2 available')
  const workspaceReads = () => visits.filter((request) => request.endsWith('/read_catalog_workspace')).length
  const readsBeforeFocus = workspaceReads()
  await focusAfterCooldown(3)
  await pause(400)
  assert.equal(workspaceReads() - readsBeforeFocus, 1, 'A focus burst coalesces into one catalog read')
  await text('3 on hand · 1 reserved · 2 available')
  await expect(`![...document.querySelectorAll('button')].some(b => b.textContent === 'Adjust')`)
  await button('Flag low stock')
  await text('Flagged low stock')
  await open('/admin/products')
  await text('Administrator access required')
  await open('/admin/reports/sales')
  await text('Administrator access required')
  const reportingRequests = visits.filter((request) => request.endsWith('/read_inventory_report_movements')).length
  await open('/admin/reports/inventory')
  await text('Administrator access required')
  assert.equal(visits.filter((request) => request.endsWith('/read_inventory_report_movements')).length, reportingRequests)
  await open('/admin/login')
  await route('/admin')
  await button('Open admin menu')
  await button('Sign out')
  await route('/admin/login')
  await login('admin')
  await route('/admin')
  await open('/admin/inventory')
  await field('.branch-filter select', 'Bacolod')
  await text('flagged low by staff at Bacolod')
  await button('Adjust')
  await field('input[name=delta]', '2')
  await field('input[name=reason]', 'Fictional browser adjustment')
  failAdjustmentOnce = true
  const adjustmentsBefore = visits.filter((request) => request.endsWith('/adjust_inventory')).length
  await evaluate(`(() => {
    const save = Array.from(document.querySelectorAll('dialog button')).find(button => button.textContent === 'Save adjustment');
    save.form.requestSubmit(save);
    save.form.requestSubmit(save);
  })()`)
  await text('Adjustment could not be confirmed')
  assert.equal(visits.filter((request) => request.endsWith('/adjust_inventory')).length, adjustmentsBefore + 1)
  await expect(`!document.body.innerText.includes('Stock adjustment saved.')`)
  await button('Save adjustment')
  await text('5 on hand · 1 reserved · 4 available')
  await button('History')
  await text('Fictional browser adjustment')
  await button('Close history')
  await expect(`!document.querySelector('.low-flag')`, 'Restocking clears the low-stock flag')
  failDirectoryOnce = true
  await open('/admin/customers')
  await text('Could not load the customer directory')
  await button('Retry')
  await text('Lifetime net collections')
  await text('₱87.55')
  await expect('document.documentElement.scrollWidth === innerWidth', 'Customer directory fits mobile viewport')
  await screenshot('customer-directory-mobile')
  await expect('!document.querySelector(\'button[aria-label^="Remove "]\')')
  await field('[aria-label="Search customers"]', ' DIRECTORY-B@EXAMPLE.INVALID ')
  await expect('document.querySelector(\'table[aria-label="Customers"] tbody\')?.textContent.includes("Browser Customer B") && !document.querySelector(\'table[aria-label="Customers"] tbody\').textContent.includes("Browser Customer A")')
  await field('.product-filter-bar select', 'has_orders')
  await text('No matching customers')
  await field('[aria-label="Search customers"]', '')
  await text('Browser Customer A')
  await button('View Browser Customer A')
  await text('Fictional Directory Artist')
  await text('DIRECTORY-FICTIONAL-1')
  await expect('document.querySelector(\'a[aria-label="Open order DIRECTORY-FICTIONAL-1"]\').getAttribute("href").startsWith("/admin/orders?order=")')
  await button('Close details')
  await field('.product-filter-bar select', 'no_orders')
  await text('Browser Customer B')
  await button('View Browser Customer B')
  await text('No linked orders')
  await open('/admin/staff')
  await button('+ Add employee')
  await field('input[name=name]', 'Browser Employee')
  await field('input[name=email]', 'employee@example.invalid')
  await field('input[name=password]', testPassword)
  await evaluate('document.querySelector("input[name=branch]").click()')
  await button('Save employee')
  await text('Browser Employee can now sign in as an employee.')
  await text('employee@example.invalid')
  await screenshot('admin-staff')
  await button('Reset password for employee@example.invalid')
  await field('input[name=password]', testPassword)
  await button('Set password')
  await text('Browser Employee has a new password.')
  directoryEnvironment = 'production'
  await open('/admin/customers')
  directoryEnvironment = 'development'
  failVoucherListOnce = true
  await open('/admin/vouchers')
  await text('Could not load vouchers')
  await button('Retry')
  await text('CHROME-EXPIRED')
  await expect('document.querySelector("table[aria-label=Vouchers] .status.expired")?.textContent === "Expired"')
  await button('+ Add voucher')
  await field('dialog input[name=code]', ' chrome-promo ')
  await field('dialog input[name=amount]', '12.05')
  await field('dialog input[name=starts]', '2003-01-01T00:00')
  await field('dialog input[name=expires]', '2099-01-01T00:00')
  await field('dialog input[name=maximum]', '2')
  await field('dialog input[name=per_customer]', '1')
  await evaluate('document.querySelector(\'dialog input[name="category"]\').click()')
  await button('Save voucher')
  await text('Voucher CHROME-PROMO saved')
  await field('[aria-label="Search vouchers"]', ' chrome-promo ')
  await text('12.05%')
  await expect('!document.querySelector("table[aria-label=Vouchers]").textContent.includes("CHROME-EXPIRED")')
  await text('Albums')
  await text('Per customer: 1')
  await expect('document.documentElement.scrollWidth === innerWidth', 'Voucher workspace fits the mobile viewport')
  await screenshot('voucher-workspace-mobile')
  await button('Activate CHROME-PROMO')
  await button('Confirm activation')
  await text('Voucher CHROME-PROMO enabled')
  await evaluate('Array.from(document.querySelectorAll(\'[aria-label="Voucher status"] button\')).find(b=>b.textContent==="Active").click()')
  await text('12.05%')
  await button('Edit CHROME-PROMO')
  await field('dialog input[name=code]', 'CHROME-EXPIRED')
  await button('Save voucher')
  await text('This voucher code is already in use')
  await field('dialog input[name=code]', 'CHROME-PROMO')
  await field('dialog select[name=kind]', 'fixed')
  await field('dialog input[name=amount]', '35.50')
  await button('Save voucher')
  await text('Voucher CHROME-PROMO saved')
  await text('₱35.5')
  await button('Deactivate CHROME-PROMO')
  await button('Confirm deactivation')
  await text('Voucher CHROME-PROMO deactivated')
  await text('No vouchers found')
  await evaluate('Array.from(document.querySelectorAll(\'[aria-label="Voucher status"] button\')).find(b=>b.textContent==="Inactive").click()')
  await expect('document.querySelector("table[aria-label=Vouchers] .status.inactive")?.textContent === "Inactive"')
  await open('/admin')
  await text('Review collections, orders and inventory for your branches.')
  await text('Average collection')
  await expect(`document.querySelector('.report-chart b.negative') !== null`)
  await screenshot('admin-overview-chart')
  await expect(`[...document.querySelectorAll('select[aria-label="Overview branch"] option')].some(option => option.value === ${JSON.stringify(catalogBranches[1].id)})`,
    'Overview branch options finish loading before applying the filter')
  await field('select[aria-label="Overview branch"]', catalogBranches[1].id)
  await expect(`document.querySelector('[aria-label="Business metrics"]')?.textContent.includes('₱-20.55')`)
  await expect(`Array.from(document.querySelectorAll('[aria-label="Business metrics"] article')).some(card => card.textContent.includes('Average collection') && card.querySelector('h2').textContent === '₱0')`)
  await button('Open admin menu')
  await expect(`document.querySelector('.signed-in-card strong')?.textContent === 'Administrator'`)
  await expect(`document.querySelector('.role-pill')?.textContent === 'Administrator'`)
  await text('Supabase sign-in')
  await text('Connected catalog')
  await expect(`!document.querySelector('nav a[href="/admin/support"]')`, 'Connected workspace excludes fictional ticketing')
  await open('/admin/support')
  await text('Page not found')
  await expect(`!document.querySelector('nav a[href="/admin/payment-verification"]')`, 'Connected workspace excludes fictional payment verification')
  await open('/admin/payment-verification')
  await text('Page not found')
  await expect(`!document.querySelector('nav a[href="/admin/wallet"]')`, 'Connected workspace excludes fictional wallet')
  await open('/admin/wallet')
  await text('Page not found')
  await expect(`!document.querySelector('nav a[href="/admin/reconciliation"]')`)
  await open('/admin/reconciliation')
  await text('Page not found')
  await expect(`!document.querySelector('nav a[href="/admin/delivery"]')`, 'Connected workspace excludes delivery preview')
  await open('/admin/delivery')
  await text('Page not found')
  await expect(`!document.querySelector('nav a[href="/admin/reservations"]')`, 'Connected workspace excludes stock reservation preview')
  await open('/admin/reservations')
  await text('Page not found')
  await expect(`!document.querySelector('nav a[href="/admin/delivery-exceptions"]')`, 'Connected workspace excludes delivery exception preview')
  await open('/admin/delivery-exceptions')
  await text('Page not found')
  await expect(`!['Administrator preview', 'Local demonstration', 'Demo Admin'].some(label => document.body.textContent.includes(label))`)
  await open('/admin/orders?order=' + placedOrder.id)
  await text('DEV-CHROME-PROOF')
  await viewport(320, 568)
  await expect(`(() => { const dialog = document.querySelector('dialog[open]'); return dialog &&
    dialog.getBoundingClientRect().width < innerWidth && dialog.getBoundingClientRect().height < innerHeight &&
    dialog.scrollWidth <= dialog.clientWidth + 1 })()`, 'Connected order review fits and scrolls inside the small-viewport dialog')
  await screenshot('admin-order-dialog-mobile-320')
  await viewport(390)
  await expect(`document.querySelector('[aria-labelledby="order-proof-heading"] label')?.textContent === 'Payment review reason'
    && document.querySelector('[aria-labelledby="order-cancellation-heading"] label')?.textContent === 'Cancellation request reason'`)
  const reviewsBefore = visits.filter((request) => request.endsWith('/review_payment_proof')).length
  await field('form[aria-label="Request cancellation"] input[name=reason]', 'Fictional cancellation reason')
  await button('Reject proof')
  await text('Enter a payment review reason.')
  assert.equal(visits.filter((request) => request.endsWith('/review_payment_proof')).length, reviewsBefore)
  await field('form[aria-label="Approve electronic payment"] input[name=reason]', 'Fictional receipt checked')
  await field('form[aria-label="Approve electronic payment"] input[name=amount]', (placedOrder.total_centavos / 100).toFixed(2))
  await evaluate(`document.querySelector('form[aria-label="Approve electronic payment"] input[name=reason]')
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`)
  await text('Choose one of the action buttons')
  assert.equal(visits.filter((request) => request.endsWith('/review_payment_proof')).length, reviewsBefore)
  failProofReviewOnce = true
  await button('Approve electronic payment')
  await text('Could not save this action')
  assert.equal(placedOrder.payment, 'awaiting_verification')
  await expect(`!document.body.innerText.includes('Order action saved.')`)
  await button('Approve electronic payment')
  await text('Approved')
  await text('Order action saved.')
  assert.equal(placedOrder.payment, 'paid')
  await open('/admin/reports/sales')
  await text('Sales by payment method')
  await text('FIXTURE-SETTLED')
  await text('FIXTURE-REFUND')
  await field('section[aria-label="Report filters"] label:first-of-type input', reportDay)
  await expect(`document.querySelector('table[aria-label="Sales activity"]')?.textContent.includes('FIXTURE-REFUND') && !document.querySelector('table[aria-label="Sales activity"]')?.textContent.includes('FIXTURE-SETTLED')`)
  await text('CSV covers all rows matching the filters')
  delayNextSalesRead = true
  await evaluate(`(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => { void blob.text().then(value => window.reportCsv = value); return create(blob) };
    HTMLAnchorElement.prototype.click = function () { window.reportFile = this.download };
    document.querySelector('table[aria-label="Sales activity"]').closest('section').querySelector('button').click();
  })()`)
  await button('Cancel export')
  await text('CSV export cancelled.')
  assert.equal(await evaluate('window.reportFile ?? null'), null)
  delayNextSalesRead = true
  await evaluate(`(() => {
    window.normalAbortTimeout = AbortSignal.timeout;
    AbortSignal.timeout = ms => window.normalAbortTimeout.call(AbortSignal, ms === 15000 ? 150 : ms);
    document.querySelector('table[aria-label="Sales activity"]').closest('section').querySelector('button').click();
  })()`)
  await text('Could not export the report')
  assert.equal(await evaluate('window.reportFile ?? null'), null)
  await text('FIXTURE-REFUND')
  await evaluate('AbortSignal.timeout = window.normalAbortTimeout; delete window.normalAbortTimeout')
  await evaluate(`document.querySelector('table[aria-label="Sales activity"]').closest('section').querySelector('button').click()`)
  await expect(`window.reportFile === 'sales.csv' && window.reportCsv?.includes('Store data') && window.reportCsv.includes('FIXTURE-REFUND') && window.reportCsv.includes('"-20.55"') && !window.reportCsv.includes('FIXTURE-SETTLED')`)
  await screenshot('report-sales-charts')
  await open('/admin/reports/best-sellers')
  await expect('!!document.querySelector(".report-chart li")')
  await screenshot('report-best-charts')
  await evaluate('document.querySelector(".report-chart button.chart-row").click()')
  await expect('!!document.querySelector("[aria-label^=\\"Back:\\"]")')
  await screenshot('report-best-drill')
  await text('Top variants')
  await text('Inspected restocks')
  await open('/admin/reports/customers')
  await text('Unlinked walk-ins')
  await expect(`!document.querySelector('table[aria-label="Top buyers"]').textContent.includes('Private walk-in fixture')`)
  await open('/admin/reports/inventory')
  await text('CSV covers this page only')
  await text('Inventory adjustment')
  await text('Estimated Retail Stock Value')
  await expect(`document.querySelector('.management-summary strong').textContent === '₱6,172.8'`)
  await expect(`[...document.querySelectorAll('table[aria-label="Stock by variant"] tbody tr')]
    .some(row => [...row.cells].map(cell => cell.textContent).join('|').includes('First version|DEV-CHROME-A|Bacolod|5|1|4'))`)
  const branchFilter = 'section[aria-label="Inventory report filters"] select'
  const movementFrom = 'section[aria-label="Stock movement date filters"] label:first-of-type input'
  await field(branchFilter, catalogBranches[1].id)
  await expect(`document.querySelector('table[aria-label="Stock movements"]')?.textContent.includes('No data for this selection')`)
  await field(branchFilter, catalogBranches[0].id)
  await text('Inventory adjustment')
  await field(movementFrom, '2026-12-12')
  await expect(`document.querySelector('table[aria-label="Stock movements"]')?.textContent.includes('No data for this selection')`)
  await open('/admin/products')
  await text('Fictional Chrome Album')
  await button('+ Add product')
  await field('input[name=name]', 'Fictional New Listing')
  await field('textarea[name=description]', 'Keep this draft through focus checks.')
  await evaluate(`void (window.fixtureProductForm = document.querySelector('form[aria-label="Add product"]'))`)
  const savedBefore = visits.filter((row) => row.endsWith('/save_catalog_listing_gallery')).length
  await field('select[name=category]', category.id)
  await field('fieldset label:nth-of-type(1) input', 'Standard')
  await field('fieldset label:nth-of-type(2) input', 'DEV-CHROME-NEW')
  await field('fieldset input[type=number]', '555.25')
  await evaluate(`(() => {const input = document.querySelector('input[type=file]'); const files = new DataTransfer();
    files.items.add(new File(['fictional text'], 'fixture.txt', {type:'text/plain'}));
    input.files = files.files; input.dispatchEvent(new Event('change', {bubbles:true}));})()`)
  await text('Choose a JPEG, PNG or WebP image up to 5 MB.')
  await evaluate(`(() => {const input = document.querySelector('input[type=file]'); const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob('${pngFixture}'), c => c.charCodeAt(0))], 'fixture.png', {type:'image/png'}));
    files.items.add(new File([Uint8Array.from(atob('${pngFixture}'), c => c.charCodeAt(0))], 'album-inclusions.png', {type:'image/png'}));
    input.files = files.files; input.dispatchEvent(new Event('change', {bubbles:true}));})()`)
  failAccessOnce = true
  failWorkspaceOnce = true
  await focusAfterCooldown()
  await text('Sign-in unavailable')
  await expect(`window.fixtureProductForm.isConnected && !window.fixtureProductForm.getClientRects().length`)
  await button('Retry access check')
  await text('Catalog could not be loaded.')
  await route('/admin/products')
  await expect(`window.fixtureProductForm === document.querySelector('form[aria-label="Add product"]') &&
    window.fixtureProductForm.getClientRects().length > 0 && document.querySelector('input[name=name]').value === 'Fictional New Listing' &&
    document.querySelector('.catalog-gallery-list input').value === 'fixture' &&
    document.querySelector('textarea[name=description]').value === 'Keep this draft through focus checks.'`)
  await button('Add variant')
  await field('fieldset:nth-of-type(2) label:nth-of-type(1) input', 'Extra version')
  await field('fieldset:nth-of-type(2) label:nth-of-type(2) input', 'DEV-CHROME-EXTRA')
  await field('fieldset:nth-of-type(2) label:nth-of-type(3) input', '666.75')
  await evaluate(`(() => {const input = document.querySelector('fieldset:nth-of-type(2) input[multiple]'); const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob('${pngFixture}'), c => c.charCodeAt(0))], 'version-cover.png', {type:'image/png'}));
    files.items.add(new File([Uint8Array.from(atob('${pngFixture}'), c => c.charCodeAt(0))], 'version-inclusions.png', {type:'image/png'}));
    input.files = files.files; input.dispatchEvent(new Event('change', {bubbles:true}));})()`)
  await button('Make cover')
  await expect(`document.querySelector('.catalog-gallery-list input').value === 'album-inclusions'`)
  await button('Add variant')
  await evaluate(`document.querySelector('fieldset:nth-of-type(3) .danger-action').click()`)
  await expect(`document.querySelectorAll('form[aria-label="Add product"] fieldset').length === 2 &&
    document.querySelector('fieldset:nth-of-type(2) input[type=number]').value === '666.75'`)
  assert.equal(visits.filter((row) => row.endsWith('/save_catalog_listing_gallery')).length, savedBefore)
  await field('fieldset:nth-of-type(2) label:nth-of-type(2) input', 'DEV-CHROME-NEW')
  await button('Save product')
  await text('Every variant needs a unique SKU.')
  await expect(`document.querySelector('.catalog-gallery-list input').value === 'album-inclusions'`)
  await field('fieldset:nth-of-type(2) label:nth-of-type(2) input', 'DEV-CHROME-EXTRA')
  failGallerySaveOnce = true
  await button('Save product')
  await text('Product could not be saved.')
  const completedUploadRequests = visits.filter((url) => url.startsWith('POST /storage/v1/object/catalog-images/')).length
  await button('Retry save')
  await text('Product saved.')
  assert.equal(visits.filter((url) => url.startsWith('POST /storage/v1/object/catalog-images/')).length, completedUploadRequests)
  await text('Fictional New Listing')
  await text('Draft')
  await button('Edit Fictional New Listing')
  await field('dialog input[name=name]', 'Fictional Revised Listing')
  failAccessOnce = true
  await evaluate('window.dispatchEvent(new Event("focus"))')
  await text('Sign-in unavailable')
  await expect(`!document.querySelector('dialog')?.open`)
  await button('Retry access check')
  await expect(`document.querySelector('dialog')?.open && document.querySelector('dialog input[name=name]').value === 'Fictional Revised Listing'`)
  await evaluate(`(() => {const input = document.querySelector('dialog .catalog-gallery-list .catalog-replace-image input'); const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob('${pngFixture}'), c => c.charCodeAt(0))], 'replacement.png', {type:'image/png'}));
    input.files = files.files; input.dispatchEvent(new Event('change', {bubbles:true}));})()`)
  await expect(`document.querySelector('dialog .catalog-gallery-list img').src.startsWith('blob:')`)
  await evaluate(`document.querySelector('dialog .catalog-gallery-list li:nth-child(2) .danger-action').click()`)
  await button('Save product')
  await text('Fictional Revised Listing')
  await button('Publish')
  await text('Product published.')
  await open('/shop')
  await text('Fictional Revised Listing')
  await text('Sold out')
  await expect(`!![...document.images].find(img => img.alt === 'album-inclusions' && img.src.includes('/object/sign/catalog-images/'))`)
  await evaluate(`([...document.querySelectorAll('.product-card')].find(row => row.textContent.includes('Fictional Revised Listing'))).querySelector('a').click()`)
  await button('Extra version')
  await expect(`document.querySelector('.main-image img').alt === 'version-cover'`)
  await button('Show image 2')
  await expect(`document.querySelector('.main-image img').alt === 'version-inclusions'`)
  const { root } = await call('DOM.getDocument', { depth: 0 })
  const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '.gallery-enlarge' })
  const { nodes: galleryNodes } = await call('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })
  assert.equal(galleryNodes[0].name.value, 'Enlarge product image')
  assert.match(galleryNodes[0].description.value, /version-inclusions/)
  await button('Enlarge product image')
  await expect(`document.querySelector('dialog[open] img').alt === 'version-inclusions'`)
  await expect(`document.activeElement.getAttribute('aria-label') === 'Close enlarged image'`)
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 })
  await expect(`document.querySelector('dialog[open] [role=status]').textContent.includes('version-cover')`)
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
  await expect(`document.querySelector('dialog[open] [role=status]').textContent.includes('version-inclusions')`)
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await expect(`!document.querySelector('dialog[open]') && document.activeElement.classList.contains('gallery-enlarge')`)
  await evaluate(`(() => {const image = document.querySelector('.main-image');
    const touch = (x) => new Touch({identifier:1,target:image,clientX:x,clientY:20});
    image.dispatchEvent(new TouchEvent('touchstart', {touches:[touch(160)],bubbles:true}));
    image.dispatchEvent(new TouchEvent('touchend', {changedTouches:[touch(80)],bubbles:true}));})()`)
  await expect(`document.querySelector('.main-image img').alt === 'album-inclusions'`)
  await expect('document.documentElement.scrollWidth === innerWidth')
  await open('/admin/products')
  await text('Fictional Revised Listing')
  const revisedRow = `[...document.querySelectorAll('tbody tr')].find(row => row.textContent.includes('Fictional Revised Listing'))`
  const unpublish = `(${revisedRow})?.querySelector('.table-actions button:nth-child(2)')`
  await expect(`!!(${unpublish}) && (${unpublish}).textContent.trim() === 'Unpublish'`)
  await evaluate(`(${unpublish}).click()`)
  await text('Product unpublished.')
  await button('Archive Fictional Revised Listing')
  await field('input[name=reason]', 'Fictional browser archive')
  await button('Confirm archive')
  await text('Product archived.')
  await evaluate(`document.querySelector('.product-filter-bar input[type=checkbox]').click()`)
  await text('Fictional Revised Listing')
  await expect('document.documentElement.scrollWidth === innerWidth')
  people.admin.role = 'restricted'
  await evaluate('window.dispatchEvent(new Event("focus"))')
  await text('This account does not have access to this area')
  await expect(`!document.querySelector('.app-shell')`)
  await button('Sign out')

  await open('/account')
  await button('Sign out')
  await open('/login?next=//example.invalid')
  await login('b')
  await route('/account')
  await open('/account/profile')
  await expect('document.querySelector("input[autocomplete=name]").value === "Browser Customer B"')
  await open('/account/addresses')
  await text('No saved addresses')
  await open('/cart')
  await text('Your bag is waiting')
  assert.equal(await evaluate('JSON.parse(localStorage.getItem("kph-storefront-bag-v1-hosted-guest")).length'), 0)
  await open('/account/addresses')
  await evaluate(`(() => {
    const key = Object.keys(localStorage).find(item => item.endsWith('-auth-token'));
    const session = JSON.parse(localStorage.getItem(key));
    session.expires_at = 1;
    localStorage.setItem(key, JSON.stringify(session));
  })()`)
  await open('/account/profile')
  await route('/login')
  await field('input[type=email]', personEmail('b'))
  await button('Forgot password?')
  await text('If the address is eligible')
  await open('/auth/callback?code=browser-recovery-code' + (recoveryFlow ? '&sb_flow_id=' + recoveryFlow : ''))
  await text('Set a new password')
  await expect('location.search === ""')
  await open('/auth/callback')
  await text('Set a new password')
  await field('input[name=password]', 'fixture-new-password')
  await field('input[name=confirmation]', 'fixture-new-password')
  await button('Update password')
  await text('Password updated')
  await open('/auth/callback?code=invalid-fixture-code')
  await text('This link could not be used')
  const exchanges = visits.filter((request) => request.endsWith('/auth/v1/token')).length
  await open('/auth/callback?code=browser-signup-code&code=second-code&next=https%3A%2F%2Fexample.invalid')
  await text('This link could not be used')
  assert.equal(visits.filter((request) => request.endsWith('/auth/v1/token')).length, exchanges,
    'Duplicate PKCE codes are rejected before token exchange')
  assert.ok(visits.includes('PUT /auth/v1/user'))
  console.log('Mocked connected Chrome voucher management, customer directory, authentication, workspace restrictions, catalog lifecycle, variant pricing, stock history, private cart, checkout, account isolation, recovery and screenshots passed.')
} finally {
  clearTimeout(timeout)
  socket?.close()
  chrome?.kill()
  await vite?.close()
}
