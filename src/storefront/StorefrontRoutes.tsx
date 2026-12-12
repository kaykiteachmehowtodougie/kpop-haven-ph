import { Route, Routes } from 'react-router'
import NotFoundPage from '../components/NotFoundPage'
import StorefrontLayout from '../layouts/StorefrontLayout'
import { RouteAccess } from '../services/RouteAccess'
import { appMode } from '../services/supabase'
import { AccountAddresses, AccountProfile, AccountWishlist } from './account/AccountDetails'
import AccountLayout from './account/AccountLayout'
import AccountOverview from './account/AccountOverview'
import ConnectedOrderHistory from './account/ConnectedOrderHistory'
import AuthCallbackPage from './pages/AuthCallbackPage'
import AuthPage from './pages/AuthPage'
import CartPage from './pages/CartPage'
import CheckoutPage from './pages/CheckoutPage'
import ConfirmationPage from './pages/ConfirmationPage'
import ConnectedCheckoutPage from './pages/ConnectedCheckoutPage'
import ConnectedConfirmationPage from './pages/ConnectedConfirmationPage'
import ConnectedPaymentPage from './pages/ConnectedPaymentPage'
import ConnectedTrackingPage from './pages/ConnectedTrackingPage'
import HelpPage from './pages/HelpPage'
import PaymentPage from './pages/PaymentPage'
import ProductPage from './pages/ProductPage'
import ShopPage from './pages/ShopPage'
import StorefrontHome from './pages/StorefrontHome'
import TrackingPage from './pages/TrackingPage'

export default function StorefrontRoutes() {
  return <Routes>
    <Route path="auth/callback" element={<div className="storefront"><main><AuthCallbackPage /></main></div>} />
    <Route element={<StorefrontLayout />}>
      <Route index element={<StorefrontHome />} />
      <Route path="shop" element={<ShopPage />} />
      <Route path="products/:productId" element={<ProductPage />} />
      <Route path="cart" element={<CartPage />} />
      <Route path="login" element={<AuthPage key="login" />} />
      <Route path="register" element={<AuthPage key="register" register />} />
      <Route path="help" element={<HelpPage />} />
      <Route element={<RouteAccess />}>
        <Route path="checkout" element={appMode === 'connected' ? <ConnectedCheckoutPage /> : <CheckoutPage />} />
        <Route path="payment" element={appMode === 'connected' ? <ConnectedPaymentPage /> : <PaymentPage />} />
        <Route path="order-confirmation" element={appMode === 'connected' ? <ConnectedConfirmationPage /> : <ConfirmationPage />} />
        <Route path="track-order" element={appMode === 'connected' ? <ConnectedTrackingPage /> : <TrackingPage />} />
        <Route path="account" element={<AccountLayout />}>
          <Route index element={appMode === 'connected' ? <ConnectedOrderHistory ordersOnly={false} /> : <AccountOverview />} />
          <Route path="orders" element={appMode === 'connected' ? <ConnectedOrderHistory ordersOnly /> : <AccountOverview ordersOnly />} />
          <Route path="wishlist" element={<AccountWishlist />} />
          <Route path="addresses" element={<AccountAddresses />} />
          <Route path="profile" element={<AccountProfile />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Route>
  </Routes>
}
