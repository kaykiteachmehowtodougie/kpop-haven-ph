import { useEffect, useState } from 'react'
import type { Fulfillment, OrderSummary, PaymentMethod } from '../../services/orders'
import { supabase } from '../../services/supabase'
import { pageCache } from '../../services/page-cache'
import { readDeadline } from '../../services/read-deadline'

export type ReportEnvironment = 'development' | 'production'
export type ReportRange = { p_from?: string; p_to?: string; p_branch?: string }
export type FinancialAmounts = {
  gross_merchandise: number; discounts: number; shipping: number; collections: number
  late_receipts: number; refunds: number; net_collections: number
}
export type FinancialTotals = FinancialAmounts & { settled_orders: number }
type BranchBreakdown = FinancialTotals & { branch: string; method: PaymentMethod | null; by_branch: number }
type Buyer = Pick<FinancialTotals, 'settled_orders' | 'collections' | 'late_receipts' | 'refunds' | 'net_collections'> & {
  customer_id: string | null; customer: string; email: string | null
}
export type Trend = { bucket: string; net_collections: number }
type ReportResult = { environment: ReportEnvironment; totals: FinancialTotals }
type Reports = {
  overview: ReportResult & {
    period_orders: { orders_placed: number; linked_customers: number }; trend: Trend[]; recent: OrderSummary[]
  }
  sales: ReportResult & { breakdown: BranchBreakdown[] }
  customers: ReportResult & { buyers: Buyer[] }
}
export type SalesActivity = FinancialAmounts & {
  id: string; occurred_at: string; kind: 'verified' | 'cash_settled' | 'late_receipt' | 'refund'
  method: PaymentMethod; reference: string; branch: string; customer: string; fulfillment: Fulfillment; items: string | null
}
type Ranking = { fulfilled_units: number; gross_merchandise: number }
type VariantRanking = Ranking & { product: string; variant: string; sku: string; restocked_units: number }
type SellerReport = {
  environment: ReportEnvironment; products: (Ranking & { product: string })[]; variants: VariantRanking[]
  artists: (Ranking & { artist: string })[]; restocks: VariantRanking[]
}
export type InventoryReport = {
  environment: ReportEnvironment; low_stock_threshold: number; rows: InventoryRow[]
}
type InventoryRow = {
  branch_id: string; branch: string; product_id: string; product: string; artist: string; category: string; supplier: string
  variant_id: string; variant: string; sku: string; on_hand: number; reserved: number; available: number
  price_centavos: number; counts_for_low_stock: boolean
}

function reportClient() {
  if (!supabase) throw new Error('Reporting connection unavailable.')
  return supabase
}

export async function readBusinessReport<T extends keyof Reports>(kind: T, range: ReportRange, signal: AbortSignal,
  grain?: 'day' | 'month', query?: string) {
  const { data, error } = await reportClient().rpc('read_business_report', {
    p_kind: kind, ...range, p_grain: grain, p_query: query,
  }).abortSignal(signal)
  if (error || !data) throw new Error('Report unavailable.')
  return data as unknown as Reports[T]
}

export async function readBestSellers(range: ReportRange, signal: AbortSignal) {
  const { data, error } = await reportClient().rpc('read_best_sellers', range).abortSignal(signal)
  if (error || !data) throw new Error('Report unavailable.')
  return data as unknown as SellerReport
}

export async function readInventoryReport(branchId: string | undefined, signal: AbortSignal) {
  const { data, error } = await reportClient().rpc('read_inventory_report_stock', { p_branch: branchId }).abortSignal(signal)
  if (error || !data) throw new Error('Report unavailable.')
  return data as unknown as InventoryReport
}

export const salesPageSize = 100
export async function readSalesActivity(range: ReportRange, signal: AbortSignal, before?: SalesActivity) {
  const { data, error } = await reportClient().rpc('read_sales_report_activity', {
    ...range, p_before_at: before?.occurred_at, p_before_id: before?.id, p_before_kind: before?.kind,
  }).abortSignal(signal)
  if (error || !data) throw new Error('Sales activity unavailable.')
  return data as unknown as SalesActivity[]
}

export function useReport<T>(load: (signal: AbortSignal) => Promise<T>, enabled = true, cacheKey?: string) {
  const [result, setResult] = useState<{ load: typeof load; retry: number; data?: T }>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void load(readDeadline(controller.signal)).then((data) => {
      if (controller.signal.aborted) return
      if (cacheKey) pageCache.set(cacheKey, data)
      setResult({ load, retry, data })
    }).catch(() => {
      if (controller.signal.aborted) return
      if (cacheKey) pageCache.delete(cacheKey)
      setResult({ load, retry })
    })
    return () => controller.abort()
  }, [cacheKey, enabled, load, retry])
  const shown = enabled && result?.load === load ? result : undefined
  const cached = enabled && cacheKey && !shown ? pageCache.get(cacheKey) as T | undefined : undefined
  return { data: shown ? shown.data : cached, error: Boolean(shown && shown.retry === retry && shown.data === undefined), retry: () => setRetry((value) => value + 1) }
}
