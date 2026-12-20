import { pageCache } from './page-cache'
import { supabase } from './supabase'

export type DeliveryArea = { city: string; province: string; postalCode: string }

export async function readDeliveryAreas(): Promise<DeliveryArea[]> {
  const cached = pageCache.get('delivery-areas') as DeliveryArea[] | undefined
  if (cached) return cached
  const { data, error } = await supabase!.rpc('read_delivery_areas')
  if (error || !Array.isArray(data) || !data.length) throw error ?? new Error('Delivery areas unavailable')
  const areas = data as DeliveryArea[]
  pageCache.set('delivery-areas', areas)
  return areas
}
