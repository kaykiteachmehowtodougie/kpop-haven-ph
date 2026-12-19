import { lazy } from 'react'
import { Route, Routes } from 'react-router'
import NotFoundPage from '../components/NotFoundPage'
import StorefrontLayout from '../layouts/StorefrontLayout'
import { RouteAccess } from '../services/RouteAccess'
import { appMode } from '../services/supabase'
import { AccountAddresses, AccountProfile, AccountWishlist } from './account/AccountDetails'
import AccountLayout from './account/AccountLayout'
import AccountOverview from './account/AccountOverview'
import AuthCallbackPage from './pages/AuthCallbackPage'
import AuthPage from './pages/AuthPage'
import CartPage from './pages/CartPage'
import CheckoutPage from './pages/CheckoutPage'
import ConfirmationPage from './pages/ConfirmationPage'
import HelpPage from './pages/HelpPage'
import PaymentPage from './pages/PaymentPage'
import ProductPage from './pages/ProductPage'
import ShopPage from './pages/ShopPage'
import StorefrontHome from './pages/StorefrontHome'
import TrackingPage from './pages/TrackingPage'

const ConnectedOrderHistory = lazy(() => import('./account/ConnectedOrderHistory'))
const ConnectedCheckoutPage = lazy(() => import('./pages/ConnectedCheckoutPage'))
const ConnectedConfirmationPage = lazy(() => import('./pages/ConnectedConfirmationPage'))
const ConnectedPaymentPage = lazy(() => import('./pages/ConnectedPaymentPage'))
const ConnectedTrackingPage = lazy(() => import('./pages/ConnectedTrackingPage'))
const GuestInquiryPage = lazy(() => import('../features/support/CustomerSupport').then(module => ({ default: module.GuestInquiryPage })))
const CustomerTicketHistory = lazy(() => import('../features/support/CustomerSupport').then(module => ({ default: module.CustomerTicketHistory })))
const NewCustomerTicket = lazy(() => import('../features/support/CustomerSupport').then(module => ({ default: module.NewCustomerTicket })))
const CustomerTicketDetail = lazy(() => import('../features/support/CustomerSupport').then(module => ({ default: module.CustomerTicketDetail })))
const CustomerPaymentVerification = lazy(() => import('../features/payment-preview/CustomerPaymentVerification'))
const CustomerWallet = lazy(() => import('../features/wallet-preview/WalletPreview').then(module => ({ default: module.CustomerWallet })))
const ReservationCheckout = lazy(() => import('../features/reservations/ReservationPreview').then(module => ({ default: module.ReservationCheckout })))
const CustomerDeliveryExceptions = lazy(() => import('../features/delivery-exceptions/DeliveryExceptions').then(module => ({ default: module.CustomerDeliveryExceptions })))
const PreorderShop = lazy(() => import('../features/preorders/CustomerPreorders').then(module => ({ default: module.PreorderShop })))
const PreorderAccount = lazy(() => import('../features/preorders/CustomerPreorders').then(module => ({ default: module.PreorderAccount })))

export default function StorefrontRoutes() {
  const demo = appMode === 'demo'
  return <Routes>
    <Route path="auth/callback" element={<div className="storefront"><main><AuthCallbackPage /></main></div>} />
    <Route element={<StorefrontLayout />}>
      <Route index element={<StorefrontHome />} />
      <Route path="shop" element={<ShopPage />} />
      {demo && <Route path="preorders" element={<PreorderShop />} />}
      <Route path="products/:productId" element={<ProductPage />} />
      <Route path="cart" element={<CartPage />} />
      <Route path="login" element={<AuthPage key="login" />} />
      <Route path="register" element={<AuthPage key="register" register />} />
      <Route path="help" element={<HelpPage />} />
      {demo && <Route path="help/inquiry" element={<GuestInquiryPage />} />}
      <Route element={<RouteAccess />}>
        <Route path="checkout" element={demo ? <CheckoutPage /> : <ConnectedCheckoutPage />} />
        {demo && <Route path="checkout/reservations" element={<ReservationCheckout />} />}
        <Route path="payment" element={demo ? <PaymentPage /> : <ConnectedPaymentPage />} />
        <Route path="order-confirmation" element={demo ? <ConfirmationPage /> : <ConnectedConfirmationPage />} />
        <Route path="track-order" element={demo ? <TrackingPage /> : <ConnectedTrackingPage />} />
        {demo && <Route path="delivery-exceptions" element={<CustomerDeliveryExceptions />} />}
        <Route path="account" element={<AccountLayout />}>
          <Route index element={demo ? <AccountOverview /> : <ConnectedOrderHistory key="overview" ordersOnly={false} />} />
          <Route path="orders" element={demo ? <AccountOverview ordersOnly /> : <ConnectedOrderHistory key="orders" ordersOnly />} />
          <Route path="wishlist" element={<AccountWishlist />} />
          <Route path="addresses" element={<AccountAddresses />} />
          <Route path="profile" element={<AccountProfile />} />
          {demo && <Route path="payment-verification" element={<CustomerPaymentVerification />} />}
          {demo && <Route path="wallet" element={<CustomerWallet />} />}
          {demo && <Route path="preorders/:id?" element={<PreorderAccount />} />}
          {demo && <Route path="support">
            <Route index element={<CustomerTicketHistory />} />
            <Route path="new" element={<NewCustomerTicket />} />
            <Route path=":ticketId" element={<CustomerTicketDetail />} />
          </Route>}
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Route>
  </Routes>
}
