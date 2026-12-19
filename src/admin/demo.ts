import { products as storefrontProducts } from '../features/catalog/products.ts'
import { manilaToday, shiftDay } from './metrics.ts'
import { branches, type AdminProduct, type Customer, type Order, type OrderLine, type StockRow, type Voucher } from './model.ts'

const suppliers = ['HYBE Labels', 'JYP Distribution', 'Weverse Supply', 'YG Collectibles', 'JYP Distribution', 'HYBE Labels']
export const demoProducts: AdminProduct[] = storefrontProducts.map(({
  id, sku, name, category, artist, price, oldPrice, badge, image, description, variants, preorder,
}, index) => ({ id, sku, name, category, artist, price, oldPrice, badge, image, description, variants, preorder, supplier: suppliers[index] }))
const inventory = [[8, 4, 10], [5, 7, 3], [4, 0, 6], [0, 3, 0], [16, 8, 13], [18, 12, 24]]
export const demoStock: StockRow[] = demoProducts.flatMap((product, index) => branches.flatMap((branch, branchIndex) =>
  product.variants.map((variant, position) => ({
    productId: product.id, variantId: variant.id, branch,
    quantity: Math.floor(inventory[index][branchIndex] / product.variants.length) + Number(position < inventory[index][branchIndex] % product.variants.length),
  })),
))

export const demoCustomers: Customer[] = [
  { id: 'mica', name: 'Mica Demo Cruz', email: 'mica@example.com' },
  { id: 'alex', name: 'Alex Demo Reyes', email: 'alex@example.com' },
  { id: 'kai', name: 'Kai Demo Garcia', email: 'kai@example.com' },
  { id: 'sam', name: 'Sam Demo Flores', email: 'sam@example.com' },
  { id: 'nina', name: 'Nina Demo Ramos', email: 'nina@example.com' },
]

export function makeOrderLine(product: AdminProduct, variantId: string, quantity: number): OrderLine | undefined {
  const variant = product.variants.find((item) => item.id === variantId)
  if (!variant || !Number.isSafeInteger(quantity) || quantity < 1) return
  return { productId: product.id, variantId, variant: variant.label, name: product.name, artist: product.artist, price: product.price, quantity }
}

const examples: Array<{
  days: number; customer: string | null; branch: Order['branch']; status: Order['status']; payment: Order['payment']; product: string; qty: number
}> = [
  { days: 0, customer: 'mica', branch: 'Silay', status: 'Processing', payment: 'Paid', product: 'daydream', qty: 2 },
  { days: 0, customer: 'alex', branch: 'Talisay', status: 'Pending', payment: 'Pending', product: 'hop', qty: 1 },
  { days: 1, customer: 'kai', branch: 'Bacolod', status: 'Ready for Pickup', payment: 'Paid', product: 'army-bomb', qty: 1 },
  { days: 2, customer: 'sam', branch: 'Silay', status: 'Shipped', payment: 'Paid', product: 'ate-tote', qty: 2 },
  { days: 3, customer: 'nina', branch: 'Bacolod', status: 'Pending', payment: 'Paid', product: 'tomorrow', qty: 3 },
  { days: 4, customer: 'mica', branch: 'Talisay', status: 'Cancelled', payment: 'Pending', product: 'hop', qty: 1 },
  { days: 5, customer: null, branch: null, status: 'Processing', payment: 'Pending', product: 'ate-tote', qty: 1 },
  { days: 6, customer: 'alex', branch: 'Bacolod', status: 'Shipped', payment: 'Paid', product: 'daydream', qty: 1 },
  { days: 17, customer: 'nina', branch: 'Silay', status: 'Shipped', payment: 'Paid', product: 'hop', qty: 2 },
  { days: 43, customer: 'kai', branch: 'Talisay', status: 'Shipped', payment: 'Paid', product: 'born-pink', qty: 2 },
]

export function createDemoOrders(): Order[] {
  const today = manilaToday()
  return examples.flatMap((example, index) => {
    const product = demoProducts.find(({ id }) => id === example.product)
    const line = product && makeOrderLine(product, product.variants[0].id, example.qty)
    if (!line) return []
    return [{
      id: 'KPH-DEMO-' + String(examples.length - index).padStart(4, '0'),
      date: shiftDay(today, -example.days), customerId: example.customer,
      customer: demoCustomers.find(({ id }) => id === example.customer)?.name ?? 'Walk-in customer',
      branch: example.branch, status: example.status, payment: example.payment,
      fulfillment: example.status === 'Ready for Pickup' ? 'Pickup' : example.branch ? 'Delivery' : 'Branch sale',
      method: example.payment === 'Paid' ? 'GCash · demo' : 'Cash · demo', lines: [line],
    }]
  })
}

export const demoVouchers: Voucher[] = [
  { id: 'welcome', code: 'HAVEN10', type: 'Percent', value: 10, minimum: 500, uses: 12, limit: 100, status: 'Active' },
  { id: 'shipping', code: 'SHIPDAY', type: 'Free shipping', value: 0, minimum: 1500, uses: 4, limit: 40, status: 'Active' },
  { id: 'drop', code: 'DROP100', type: 'Fixed amount', value: 100, minimum: 1000, uses: 0, limit: 50, status: 'Scheduled' },
  { id: 'old', code: 'OLDERA', type: 'Percent', value: 10, minimum: 0, uses: 30, limit: 30, status: 'Expired' },
]
