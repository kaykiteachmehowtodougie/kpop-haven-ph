import type { OrderSummary } from '../../services/orders'
import { supabase } from '../../services/supabase'
import type { ReportEnvironment } from '../reports/report-api'

export type CustomerActivity = 'all' | 'has_orders' | 'no_orders'
type CustomerContact = { id: string; display_name: string; email: string | null }
type CustomerRow = CustomerContact & { order_count: number; lifetime_net_centavos: number }
type Directory = { customers: CustomerRow[]; total: number; environment: ReportEnvironment }
type CustomerDetails = {
  customer: CustomerContact & { phone: string | null; favorite_artist: string; archived: boolean }
  orders: OrderSummary[]
  order_total: number
}

export const customerPageSize = 30

export async function readCustomerDirectory(query: string, activity: CustomerActivity, offset: number, signal: AbortSignal) {
  if (!supabase) throw new Error('Customer directory unavailable.')
  const { data, error } = await supabase.rpc('read_customer_directory', {
    p_query: query, p_activity: activity, p_offset: offset, p_limit: customerPageSize,
  }).abortSignal(signal)
  if (error || !data) throw new Error('Customer directory unavailable.')
  return data as unknown as Directory
}

export async function readCustomerManagementDetail(id: string, offset: number, signal: AbortSignal) {
  if (!supabase) throw new Error('Customer details unavailable.')
  const { data, error } = await supabase.rpc('read_customer_management_detail', {
    p_customer: id, p_offset: offset, p_limit: customerPageSize,
  }).abortSignal(signal)
  if (error) throw new Error('Customer details unavailable.')
  return data as unknown as CustomerDetails | null
}
