import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { addQuantity, bagItems, bagStorageKey, readBag, setQuantity, type BagLine } from '../features/bag/bag'
import { reviewStorefrontBag, type CheckoutSelection } from '../services/checkout'
import { useCustomerBag } from './useCustomerBag'
import { appMode } from '../services/supabase'
import { usePublicCatalog } from './usePublicCatalog'
import type { Product } from '../features/catalog/products'
import { storefrontContext } from './StorefrontContext'

const storageKey = bagStorageKey + '-hosted-guest'

function loadBag() {
  try { return readBag(localStorage.getItem(storageKey)) }
  catch { return [] }
}

export function StorefrontProvider({ children, identity, customer }: { children: ReactNode; identity: string; customer: boolean }) {
  const [bag, setBag] = useState(loadBag)
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(bag)) }
    catch { /* The bag remains usable in memory when browser storage is unavailable. */ }
  }, [bag])

  return <StorefrontStateProvider key={identity + ':' + customer} guestBag={bag} setGuestBag={setBag} customer={customer}>{children}</StorefrontStateProvider>
}

function StorefrontStateProvider({ guestBag, setGuestBag, customer, children }: {
  guestBag: BagLine[]
  setGuestBag: Dispatch<SetStateAction<BagLine[]>>
  customer: boolean
  children: ReactNode
}) {
  const connected = appMode === 'connected'
  const accountBag = useCustomerBag(connected && customer, guestBag, () => setGuestBag([]))
  // Only signed-in customers have a bag; a guest bag left from before is merged when they sign in.
  const bag = connected && customer ? accountBag.lines : []
  const reviewInputs = JSON.stringify(bag.map(({ variantId, quantity }) => ({ variantId, quantity })))
  const [review, setReview] = useState<{ key: string; rows?: Awaited<ReturnType<typeof reviewStorefrontBag>> }>()
  const [reviewAttempt, setReviewAttempt] = useState(0)
  const [selection, setSelection] = useState<CheckoutSelection>()
  useEffect(() => {
    if (!connected || reviewInputs === '[]') return
    const controller = new AbortController()
    void reviewStorefrontBag(JSON.parse(reviewInputs), controller.signal).then(
      (rows) => { if (!controller.signal.aborted) setReview({ key: reviewInputs, rows }) },
      () => { if (!controller.signal.aborted) setReview({ key: reviewInputs }) },
    )
    return () => controller.abort()
  }, [connected, reviewInputs, reviewAttempt])
  useEffect(() => {
    if (!connected) return
    const refresh = () => setReviewAttempt((value) => value + 1)
    window.addEventListener('focus', refresh)
    const interval = window.setInterval(refresh, 60_000)
    return () => {
      window.removeEventListener('focus', refresh)
      window.clearInterval(interval)
    }
  }, [connected])
  const catalog = usePublicCatalog()
  const lookup = (id: string | undefined) => catalog.products.find((product) => product.id === id)
  const items = bagItems(bag, lookup, connected)
  const count = (connected ? bag : items).reduce((sum, line) => sum + line.quantity, 0)
  const subtotal = items.reduce((sum, line) => sum + line.quantity * line.price, 0)
  const [wishlist, setWishlist] = useState<string[]>([])
  const [voucher, updateVoucher] = useState('')
  const [toast, setToast] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(toastTimer.current), [])

  function showToast(message: string) {
    setToast(message)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 2400)
  }

  function add(product: Product, quantity = 1, variantId = (product.variants.find((variant) => variant.available !== false) ?? product.variants[0]).id,
    onSaved?: () => void) {
    if (!customer || catalog.catalogStale) return false
    if (connected && (accountBag.bagBusy || accountBag.bagRevision == null)) {
      showToast('Your bag is updating. Try again shortly.')
      return false
    }
    if (!product.variants.some((variant) => variant.id === variantId && variant.available !== false)) {
      showToast('This variant is currently unavailable.')
      return false
    }
    if (connected && addQuantity(bag, product.id, variantId, quantity, lookup) === bag) {
      showToast('This quantity exceeds the bag limit.')
      return false
    }
    const next = (current: BagLine[]) => addQuantity(current, product.id, variantId, quantity, lookup)
    const added = () => {
      showToast(`${product.name} added to your bag`)
      onSaved?.()
    }
    if (connected) accountBag.setBag(next, added)
    else added()
    return true
  }

  function update(line: BagLine, quantity: number, onSaved?: () => void) {
    const next = (current: BagLine[]) => setQuantity(current, line.productId, line.variantId, quantity, lookup)
    if (connected && customer) accountBag.setBag(next, onSaved)
  }

  return (
    <storefrontContext.Provider value={{
      ...catalog, bag, items, count, subtotal, add, update, wishlist, canShop: customer,
      bagRevision: accountBag.bagRevision, bagBusy: connected && customer && accountBag.bagBusy,
      bagError: accountBag.bagError, bagReview: review?.key === reviewInputs ? review.rows : undefined,
      reviewError: review?.key === reviewInputs && !review.rows,
      retryBag: () => {
        setReviewAttempt((value) => value + 1)
        if (customer && !accountBag.bagBusy) accountBag.reloadBag()
      },
      orderPlaced: accountBag.orderPlaced, selection, setSelection,
      toggleWishlist: (id) => setWishlist((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]),
      moveToWishlist: (line) => update(line, 0, () => {
        setWishlist((current) => current.includes(line.productId) ? current : [...current, line.productId])
        showToast('Moved to your wishlist for this visit.')
      }),
      removeUnavailableWishlist: () => {
        if (catalog.catalogStatus === 'ready' && !catalog.catalogStale) setWishlist((current) => current.filter((id) => lookup(id)))
      },
      voucher,
      toast,
      setVoucher: updateVoucher,
    }}>
      {children}
    </storefrontContext.Provider>
  )
}
