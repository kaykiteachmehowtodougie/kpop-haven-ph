import type { BagLine } from '../features/bag/bag'
import type { AppEnvironment } from './auth-rules'
import type { Database } from './database.types'
import { supabase } from './supabase'

export type CheckoutPayment = Database['public']['Enums']['payment_method']
export type CheckoutMethod = Database['public']['Enums']['fulfillment_method']
export type CheckoutSelection = {
  revision: number
  method: CheckoutMethod
  payment: CheckoutPayment
  address?: string
  branch?: string
  date?: string
  voucher?: string
  name?: string
  phone?: string
  notes?: string
}
export type BagSnapshot = { revision: number; lines: BagLine[] }
export type CheckoutQuote = {
  key: string
  branch: string
  branch_name: string
  subtotal: number
  discount: number
  shipping: number
  payment_methods: CheckoutPayment[]
  voucher_snapshot: { code: string; kind: string } | null
  cart: { variant_id: string; quantity: number; price_centavos: number; name: string; label: string }[]
}
export type OrderingAvailability = { environment: AppEnvironment | 'unconfigured' | null; placement_allowed: boolean }
export type CheckoutOptions = OrderingAvailability & {
  pickup: { id: string; name: string; address?: string }[]
  recipient: string
  phone: string | null
}

export function orderingUnavailable(environment: OrderingAvailability['environment']) {
  return environment === 'development' || environment === 'staging'
    ? 'Ordering is available only to approved fictional test accounts.' : 'Ordering is currently unavailable.'
}

function client() {
  if (!supabase) throw new Error('Checkout connection is unavailable.')
  return supabase
}

export async function readCheckoutBag(): Promise<BagSnapshot> {
  const { data, error } = await client().rpc('read_checkout_bag')
  if (error) throw error
  return data as BagSnapshot
}

export async function writeCheckoutBag(lines: BagLine[], revision: number, merge = false): Promise<BagSnapshot> {
  const { data, error } = await client().rpc('write_checkout_bag', {
    p_lines: lines.map(({ variantId, quantity }) => ({ variantId, quantity })), p_revision: revision, p_merge: merge,
  })
  if (error) throw error
  return data as BagSnapshot
}

export async function reviewStorefrontBag(lines: BagLine[], signal: AbortSignal) {
  const { data, error } = await client().rpc('review_storefront_bag', {
    p_lines: lines.map(({ variantId, quantity }) => ({ variantId, quantity })),
  }).abortSignal(signal)
  if (error) throw error
  return data
}

export async function readCheckoutOptions(signal: AbortSignal): Promise<CheckoutOptions> {
  const { data, error } = await client().rpc('read_checkout_options').abortSignal(signal)
  if (error) throw error
  return data as CheckoutOptions
}

export async function readWalkInAvailability(signal: AbortSignal): Promise<OrderingAvailability> {
  const { data, error } = await client().rpc('read_walk_in_availability').abortSignal(signal)
  if (error) throw error
  return data as OrderingAvailability
}

function args(options: CheckoutSelection) {
  return {
    p_revision: options.revision, p_method: options.method, p_payment: options.payment,
    p_address: options.address || undefined, p_branch: options.branch || undefined,
    p_date: options.date || undefined, p_voucher: options.voucher || undefined,
    p_name: options.name, p_phone: options.phone, p_notes: options.notes,
  }
}

export async function reviewCheckout(options: CheckoutSelection, signal: AbortSignal): Promise<CheckoutQuote> {
  const { data, error } = await client().rpc('review_checkout', args(options)).abortSignal(signal)
  if (error) throw error
  return data as CheckoutQuote
}

export async function submitCheckout(options: CheckoutSelection, expected: string, request: string) {
  const { data, error } = await client().rpc('submit_checkout', {
    ...args(options), p_expected: expected, p_request: request,
  })
  if (error || !data) throw error ?? new Error('Order response was interrupted.')
  return data
}

export async function findCheckoutOrder(request: string) {
  const { data, error } = await client().rpc('find_checkout_order', { p_request: request })
  if (error) throw error
  return data
}

export function checkoutError(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'code' in error && 'message' in error && typeof error.message === 'string'
    && ['22023', '42501', '40001', 'P0001'].includes(String(error.code))) return error.message
  return fallback
}
