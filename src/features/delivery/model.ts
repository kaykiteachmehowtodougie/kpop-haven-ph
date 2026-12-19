export const deliveryZones = {
  local: 'Bacolod, Talisay and Silay',
  negros: 'Other Negros Occidental',
  visayas: 'Other Visayas',
  luzon: 'Luzon',
  mindanao: 'Mindanao',
} as const

export type ZoneId = keyof typeof deliveryZones
export const zoneIds = Object.keys(deliveryZones) as ZoneId[]
export type DeliveryMode = 'courier' | 'in-house'
export type AddressLocation = { city: string; province: string; postal: string }
export type Destination = AddressLocation & { id: string; zone: ZoneId }
export type ZoneRule = Readonly<{ enabled: boolean; cod: boolean; fee: number }>
export type Courier = Readonly<{
  id: string; name: string; mode: DeliveryMode; enabled: boolean; cod: boolean; zones: readonly ZoneId[]
}>
export type Surcharge = Readonly<{ threshold: number; fee: number }>
export type DeliverySettings = Readonly<{
  zones: Readonly<Record<ZoneId, ZoneRule>>
  couriers: readonly Courier[]
  heavy: Surcharge
  oversized: Surcharge
}>
export type DeliveryVersion = DeliverySettings & Readonly<{ id: number; effectiveOn: string }>
export type Parcel = Readonly<{ grams: number; longestCm: number }>
export type DeliveryQuote = Readonly<{
  version: number; effectiveOn: string; destination: Readonly<Destination>; courier: Courier; parcel: Parcel
  subtotal: number; discount: number; standard: number; waiver: number; heavy: number; oversized: number
  shipping: number; total: number; codEligible: boolean
}>
export type Shipment = Readonly<{
  reference: string; quote: DeliveryQuote; placedOn: string; status: 'Preparing' | 'Dispatched' | 'Delivered' | 'Cancelled'
  tracking?: string
}>

export function modeLabel(mode: DeliveryMode) {
  return mode === 'courier' ? 'Third-party courier' : 'In-house delivery'
}
