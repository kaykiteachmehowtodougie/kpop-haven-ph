import { voucherDiscount, type VoucherState } from '../../features/checkout/preview'
import type { AddressLocation } from '../../features/delivery/model'
import { parcelForBag } from '../../features/delivery/pricing'
import type { StorefrontState } from '../StorefrontContext'

export function previewDeliveryInput(
  address: AddressLocation, courierId: string, items: StorefrontState['items'], subtotal: number, voucher: VoucherState,
) {
  return {
    input: {
      address, courierId, parcel: parcelForBag(items), subtotal: Math.round(subtotal * 100),
      discount: Math.round(voucherDiscount(subtotal, voucher) * 100),
    },
    bagKey: JSON.stringify(items.map(({ key, quantity, price }) => [key, quantity, Math.round(price * 100)]).sort()),
  }
}
