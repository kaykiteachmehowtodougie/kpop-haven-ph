import { lazy, useEffect } from 'react'
import { Route, Routes } from 'react-router'
import NotFoundPage from '../components/NotFoundPage'
import StorefrontLayout from '../layouts/StorefrontLayout'
import { RouteAccess } from '../services/RouteAccess'
import { AccountAddresses, AccountProfile, AccountWishlist } from './account/AccountDetails'
import AccountLayout from './account/AccountLayout'
import AuthCallbackPage from './pages/AuthCallbackPage'
import ConnectedAuthPage from './pages/ConnectedAuthPage'
import CartPage from './pages/CartPage'
import HelpPage from './pages/HelpPage'
import ProductPage from './pages/ProductPage'
import ShopPage from './pages/ShopPage'
import StorefrontHome from './pages/StorefrontHome'

const loadConnectedOrderHistory = () => import('./account/ConnectedOrderHistory')
const ConnectedOrderHistory = lazy(loadConnectedOrderHistory)
const loadConnectedCheckoutPage = () => import('./pages/ConnectedCheckoutPage')
const ConnectedCheckoutPage = lazy(loadConnectedCheckoutPage)
const loadConnectedConfirmationPage = () => import('./pages/ConnectedConfirmationPage')
const ConnectedConfirmationPage = lazy(loadConnectedConfirmationPage)
const loadConnectedPaymentPage = () => import('./pages/ConnectedPaymentPage')
const ConnectedPaymentPage = lazy(loadConnectedPaymentPage)
const loadConnectedTrackingPage = () => import('./pages/ConnectedTrackingPage')
const ConnectedTrackingPage = lazy(loadConnectedTrackingPage)

export default function StorefrontRoutes() {
  // Once the first page is up, fetch the rest so opening them does not wait.
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const load of [loadConnectedOrderHistory, loadConnectedCheckoutPage, loadConnectedConfirmationPage, loadConnectedPaymentPage, loadConnectedTrackingPage]) void load().catch(() => {})
    }, 1500)
    return () => clearTimeout(timer)
  }, [])
  return <Routes>
    <Route path="auth/callback" element={<div className="storefront"><main><AuthCallbackPage /></main></div>} />
    <Route element={<StorefrontLayout />}>
      <Route index element={<StorefrontHome />} />
      <Route path="shop" element={<ShopPage />} />
      <Route path="products/:productId" element={<ProductPage />} />
      <Route path="cart" element={<CartPage />} />
      <Route path="login" element={<ConnectedAuthPage key="login" />} />
      <Route path="register" element={<ConnectedAuthPage key="register" register />} />
      <Route path="help" element={<HelpPage />} />
      <Route element={<RouteAccess />}>
        <Route path="checkout" element={<ConnectedCheckoutPage />} />
        <Route path="payment" element={<ConnectedPaymentPage />} />
        <Route path="order-confirmation" element={<ConnectedConfirmationPage />} />
        <Route path="track-order" element={<ConnectedTrackingPage />} />
        <Route path="account" element={<AccountLayout />}>
          <Route index element={<ConnectedOrderHistory key="overview" ordersOnly={false} />} />
          <Route path="orders" element={<ConnectedOrderHistory key="orders" ordersOnly />} />
          <Route path="wishlist" element={<AccountWishlist />} />
          <Route path="addresses" element={<AccountAddresses />} />
          <Route path="profile" element={<AccountProfile />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Route>
  </Routes>
}
