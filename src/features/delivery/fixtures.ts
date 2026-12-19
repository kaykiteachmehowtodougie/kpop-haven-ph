import type { DeliveryVersion, Destination, Parcel } from './model.ts'
import { zoneIds } from './model.ts'

export const destinations: readonly Readonly<Destination>[] = [
  { id: 'bacolod', city: 'Bacolod', province: 'Negros Occidental', postal: '6100', zone: 'local' },
  { id: 'talisay-negros', city: 'Talisay', province: 'Negros Occidental', postal: '6115', zone: 'local' },
  { id: 'silay', city: 'Silay', province: 'Negros Occidental', postal: '6116', zone: 'local' },
  { id: 'victorias', city: 'Victorias', province: 'Negros Occidental', postal: '6119', zone: 'negros' },
  { id: 'kabankalan', city: 'Kabankalan', province: 'Negros Occidental', postal: '6111', zone: 'negros' },
  { id: 'iloilo', city: 'Iloilo City', province: 'Iloilo', postal: '5000', zone: 'visayas' },
  { id: 'talisay-cebu', city: 'Talisay', province: 'Cebu', postal: '6045', zone: 'visayas' },
  { id: 'cebu', city: 'Cebu City', province: 'Cebu', postal: '6000', zone: 'visayas' },
  { id: 'quezon-city', city: 'Quezon City', province: 'Metro Manila', postal: '1100', zone: 'luzon' },
  { id: 'baguio', city: 'Baguio', province: 'Benguet', postal: '2600', zone: 'luzon' },
  { id: 'davao', city: 'Davao City', province: 'Davao del Sur', postal: '8000', zone: 'mindanao' },
  { id: 'cagayan-de-oro', city: 'Cagayan de Oro', province: 'Misamis Oriental', postal: '9000', zone: 'mindanao' },
]

export const initialVersion: DeliveryVersion = {
  id: 1,
  effectiveOn: '2026-01-01',
  zones: {
    local: { enabled: true, cod: true, fee: 8_000 },
    negros: { enabled: true, cod: true, fee: 12_000 },
    visayas: { enabled: true, cod: false, fee: 18_000 },
    luzon: { enabled: true, cod: true, fee: 22_000 },
    mindanao: { enabled: true, cod: false, fee: 25_000 },
  },
  couriers: [
    { id: 'express', name: 'J&T Express', mode: 'courier', enabled: true, cod: true, zones: zoneIds },
    { id: 'lbc', name: 'LBC', mode: 'courier', enabled: true, cod: false, zones: ['negros', 'visayas', 'luzon', 'mindanao'] },
    { id: 'haven', name: 'Haven local delivery', mode: 'in-house', enabled: true, cod: true, zones: ['local'] },
  ],
  heavy: { threshold: 2_000, fee: 5_000 },
  oversized: { threshold: 60, fee: 7_500 },
}

export const packageFixtures: Readonly<Record<string, Parcel>> = {
  daydream: { grams: 600, longestCm: 28 },
  'daydream:set-of-2': { grams: 1_200, longestCm: 28 },
  hop: { grams: 550, longestCm: 28 },
  'army-bomb': { grams: 2_100, longestCm: 65 },
  'born-pink': { grams: 150, longestCm: 20 },
  'ate-tote': { grams: 300, longestCm: 35 },
  tomorrow: { grams: 450, longestCm: 25 },
}
