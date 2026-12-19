import { destinations, initialVersion } from '../delivery/fixtures.ts'
import { quoteDelivery } from '../delivery/pricing.ts'
import { walletOwners } from '../wallet-preview/model.ts'
import type { Source } from './model.ts'

export function exceptionFixtures(now: Date): Source[] {
  const at = new Date(now.getTime() - 2 * 3_600_000).toISOString()
  return [
    { branch: 'Bacolod', location: 'bacolod', owner: walletOwners[0].id, cod: true, electronic: 0, wallet: 0, protectedPayment: false },
    { branch: 'Bacolod', location: 'bacolod', owner: walletOwners[0].id, cod: false, electronic: 146_000, wallet: 0, protectedPayment: false },
    { branch: 'Talisay', location: 'talisay-negros', owner: walletOwners[0].id, cod: false, electronic: 105_000, wallet: 41_000, protectedPayment: false },
    { branch: 'Silay', location: 'silay', owner: walletOwners[1].id, cod: false, electronic: 23_000, wallet: 0, protectedPayment: true },
    { branch: 'Talisay', location: 'talisay-negros', owner: walletOwners[0].id, cod: true, electronic: 0, wallet: 0, protectedPayment: false },
  ].map((fixture, index) => {
    const address = destinations.find(row => row.id === fixture.location)!
    const quote = quoteDelivery(initialVersion, { address, courierId: 'express', subtotal: 138_000,
      discount: 0, parcel: { grams: 300, longestCm: 20 } })!
    return { ...fixture, branch: fixture.branch as Source['branch'], order: `EX-DEMO-${index + 1}`, shipment: `DEMO-SHIP-${index + 1}`,
      tracking: `DEMO-TRACK-${index + 1}`, dispatchedAt: at, quote,
      lines: [{ productId: 'born-pink', variantId: 'holographic', quantity: 2 }] }
  })
}
