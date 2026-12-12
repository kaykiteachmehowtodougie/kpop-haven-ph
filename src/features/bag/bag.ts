import { findProduct } from '../catalog/products.ts'

export type BagLine = { productId: string; variantId: string; quantity: number; priceAtAdd?: number }

export const bagStorageKey = 'kph-storefront-bag-v1'

export function lineKey(productId: string, variantId: string) {
  return `${productId}:${variantId}`
}

export function setQuantity(bag: BagLine[], productId: string, variantId: string, quantity: number, lookup = findProduct) {
  if (!Number.isSafeInteger(quantity) || quantity < 0) return bag
  if (quantity === 0) return bag.filter((line) => line.productId !== productId || line.variantId !== variantId)
  const product = lookup(productId)
  if (!product) return bag

  const otherUnits = bag.reduce((sum, line) => sum + (
    line.productId === productId && line.variantId !== variantId ? line.quantity : 0
  ), 0)
  const variant = product.variants.find((item) => item.id === variantId)
  if (!variant) return bag
  const index = bag.findIndex((line) => line.productId === productId && line.variantId === variantId)
  if (product.connected && (!variant.available && quantity > (bag[index]?.quantity ?? 0) || quantity > 1000 || (index === -1 && bag.length >= 100))) return bag
  const next = product.connected ? quantity : Math.min(quantity, Math.max(0, product.stock - otherUnits))
  if (next === 0) return index === -1 ? bag : bag.filter((_, position) => position !== index)
  const line: BagLine = { productId, variantId, quantity: next }
  if (product.connected) line.priceAtAdd = bag[index]?.priceAtAdd ?? Math.round((variant.price ?? product.price) * 100)
  return index === -1 ? [...bag, line] : bag.map((existing, position) => position === index ? line : existing)
}

export function addQuantity(bag: BagLine[], productId: string, variantId: string, quantity: number, lookup = findProduct) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) return bag
  const current = bag.find((line) => line.productId === productId && line.variantId === variantId)
  return setQuantity(bag, productId, variantId, (current?.quantity ?? 0) + quantity, lookup)
}

export function readBag(raw: string | null, connected = false): BagLine[] {
  if (!raw) return []
  try {
    const entries: unknown = JSON.parse(raw)
    if (!Array.isArray(entries)) return []
    return entries.reduce<BagLine[]>((bag, entry: unknown) => {
      if (!entry || typeof entry !== 'object') return bag
      if (!('productId' in entry) || !('variantId' in entry) || !('quantity' in entry)) return bag
      const { productId, variantId, quantity } = entry
      const observed = 'priceAtAdd' in entry && typeof entry.priceAtAdd === 'number' && Number.isSafeInteger(entry.priceAtAdd) ? entry.priceAtAdd : undefined
      if (typeof productId !== 'string' || typeof variantId !== 'string' || typeof quantity !== 'number' || quantity <= 0) return bag
      if (connected) return Number.isSafeInteger(quantity) && quantity <= 1000 && bag.length < 100 && !bag.some((line) => lineKey(line.productId, line.variantId) === lineKey(productId, variantId))
        ? [...bag, { productId, variantId, quantity, ...(observed == null ? {} : { priceAtAdd: observed }) }] : bag
      return addQuantity(bag, productId, variantId, quantity)
    }, [])
  } catch {
    return []
  }
}

export function bagItems(bag: BagLine[], lookup = findProduct, includeUnavailable = false) {
  return bag.flatMap((line) => {
    const product = lookup(line.productId)
    const variant = product?.variants.find((item) => item.id === line.variantId)
    return product && variant && (includeUnavailable || variant.available !== false)
      ? [{ ...line, product, variant, price: variant.price ?? product.price, imageAsset: variant.imageAsset ?? product.imageAsset,
        key: lineKey(product.id, variant.id) }] : []
  })
}
