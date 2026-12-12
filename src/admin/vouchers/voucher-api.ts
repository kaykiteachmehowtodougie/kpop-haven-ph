import { supabase } from '../../services/supabase'
import type { ReportEnvironment } from '../reports/report-api'
import type { VoucherInput, VoucherKind } from './voucher-input'

export type VoucherStatusFilter = 'all' | 'active' | 'inactive'
export type VoucherCategory = { id: string; name: string }
export type ConnectedVoucher = {
  id: string; code: string; kind: VoucherKind; amount: number; minimum_centavos: number
  starts_at: string; expires_at: string; enabled: boolean; maximum_uses: number | null; per_customer_uses: number | null
  category_ids: string[]; reserved: number; redeemed: number; released: number
  status: 'Active' | 'Inactive' | 'Scheduled' | 'Expired' | 'Exhausted'
}
type VoucherWorkspace = { vouchers: ConnectedVoucher[]; categories: VoucherCategory[]; total: number; environment: ReportEnvironment }
export const voucherPageSize = 30

export async function readVoucherWorkspace(query: string, status: VoucherStatusFilter, offset: number, signal: AbortSignal) {
  if (!supabase) throw new Error('Voucher workspace unavailable.')
  const { data, error } = await supabase.rpc('read_voucher_workspace', {
    p_query: query, p_status: status, p_offset: offset, p_limit: voucherPageSize,
  }).abortSignal(signal)
  if (error || !data) throw new Error('Voucher workspace unavailable.')
  return data as unknown as VoucherWorkspace
}

const saveErrors: Record<string, string> = {
  '23505': 'This voucher code is already in use. Choose a different code.',
  '42501': 'Administrator access is required to change vouchers.',
  '22023': 'Voucher settings are invalid or have changed. Check the validity, categories and use limits.',
}

export async function saveConnectedVoucher(input: VoucherInput) {
  if (!supabase) throw new Error('Voucher workspace unavailable.')
  const { error } = await supabase.rpc('save_voucher', input)
  if (error) throw new Error(saveErrors[error.code] ?? 'Could not save the voucher. Refresh the list before retrying.')
}

export async function changeVoucherActivation(voucher: ConnectedVoucher) {
  if (!supabase) throw new Error('Voucher workspace unavailable.')
  const { error } = await supabase.rpc('set_voucher_enabled', { p_voucher: voucher.id, p_enabled: !voucher.enabled })
  if (error) throw new Error(saveErrors[error.code] ?? 'Could not change activation. Refresh the list before retrying.')
}
