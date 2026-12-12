import type { Database } from './database.types'
import { supabase } from './supabase'

type Enums = Database['public']['Enums']
export type Fulfillment = Enums['fulfillment_state']
export type PaymentMethod = Enums['payment_method']
type RequestState = Enums['request_state']
export type OrderSummary = {
  id: string; reference: string; placed_at: string; method: Enums['fulfillment_method']
  fulfillment: Fulfillment; payment: Enums['payment_state']; total_centavos: number
  branch: string; customer: string | null; items: string | null; units: number | null
}

export type OrderDetail = Omit<OrderSummary, 'customer' | 'items' | 'units'> & {
  subtotal_centavos: number; discount_centavos: number; shipping_centavos: number; payment_method: PaymentMethod
  deadline: string | null; ready_notice_issued_at: string | null
  contact: Record<string, string | null>; destination: Record<string, string | null>
  lines: { variant_id: string; name: string; sku: string; variant: string; quantity: number; unit_centavos: number }[]
  shipment: { courier: string; tracking_reference: string | null; dispatched_at: string; delivered_at: string | null } | null
  timeline: { id: string; fulfillment: Fulfillment | null; payment: Enums['payment_state'] | null; at: string; actor?: string | null; reason?: string }[]
  proofs: { id: string; object_name: string; submitted_reference: string | null; submitted_at: string
    reviewed_at: string | null; accepted: boolean | null; rejection_reason: string | null }[]
  cancellations: { id: string; state: RequestState; reason: string }[]
  claims: { id: string; state: RequestState; reason: string; evidence: string[] }[]
  receipts: { id: string; kind: string; amount_centavos: number; reference: string; at: string; actor: string | null }[]
  refunds: { id: string; receipt_id: string | null; state: RequestState; amount_centavos: number; at: string; completed_at: string | null }[]
}

export function orderClient() {
  if (!supabase) throw new Error('Order connection is unavailable.')
  return supabase
}

export async function readOrderList(options: {
  workspace?: boolean; query?: string; branch?: string; state?: Fulfillment; before?: OrderSummary
}, signal: AbortSignal) {
  const { data, error } = await orderClient().rpc('read_order_list', {
    p_workspace: options.workspace, p_query: options.query, p_branch: options.branch,
    p_state: options.state, p_before_date: options.before?.placed_at, p_before_id: options.before?.id,
  }).abortSignal(signal)
  if (error) throw error
  return data as unknown as OrderSummary[]
}

export async function readOrderDetail(key: string, workspace: boolean, signal: AbortSignal) {
  const { data, error } = await orderClient().rpc('read_order_detail', { p_key: key, p_workspace: workspace }).abortSignal(signal)
  if (error) throw error
  return data as unknown as OrderDetail | null
}

const proofFormats = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' } as const
type PrivateBucket = 'payment-proofs' | 'claim-evidence'

export function privateUploadPath(user: string, subject: string, file: File) {
  const extension = proofFormats[file.type as keyof typeof proofFormats]
  if (!extension || file.size < 1 || file.size > 5 * 1024 * 1024) {
    throw new Error('Select a PDF, JPEG or PNG up to 5 MB.')
  }
  return user + '/' + subject + '/' + crypto.randomUUID() + '.' + extension
}

export async function uploadOrderFile(bucket: PrivateBucket, path: string, file: File) {
  const { error } = await orderClient().storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false })
  if (error && !('statusCode' in error && String(error.statusCode) === '409')
    && !('code' in error && error.code === 'Duplicate')) throw error
}

export async function downloadOrderFile(bucket: PrivateBucket, path: string) {
  const { data, error } = await orderClient().storage.from(bucket).download(path)
  if (error) throw error
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = (bucket === 'payment-proofs' ? 'payment-proof' : 'claim-evidence') + '.' + path.split('.').at(-1)
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
