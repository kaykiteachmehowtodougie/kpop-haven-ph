import { supabase } from '../../services/supabase'

export type LowStockFlag = { branch_id: string; variant_id: string; flagged_at: string }

export async function readLowStockFlags(signal: AbortSignal): Promise<LowStockFlag[]> {
  const { data, error } = await supabase!.rpc('read_low_stock_flags').abortSignal(signal)
  if (error || !data) throw new Error('Low-stock flags unavailable.')
  return data
}

export async function setLowStockFlag(branchId: string, variantId: string, flagged: boolean) {
  const { error } = await supabase!.rpc('set_low_stock_flag', { p_branch: branchId, p_variant: variantId, p_flagged: flagged })
  if (error) throw new Error(error.code === 'PGRST202' ? 'Run the latest staff SQL in Supabase, then try again.' : 'The flag could not be saved. Try again.')
}
