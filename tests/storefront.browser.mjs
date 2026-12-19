import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { completePreviewMfa } from './helpers/preview-mfa.mjs'

const origin = process.env.KPH_TEST_ORIGIN ?? 'http://localhost:5173'
const chromePath = process.env.KPH_CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const screenshots = process.env.KPH_SCREENSHOTS_DIR ?? 'docs/screenshots/phase-3'
const profile = await mkdtemp(join(tmpdir(), 'kph-phase3-chrome-'))
const chrome = spawn(chromePath, [
  '--headless=new', '--disable-gpu', '--disable-background-networking', '--hide-scrollbars', '--no-first-run',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
let stderr = ''
chrome.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-1500) })
chrome.on('error', (error) => { stderr += error.message })
let socket
const timeout = setTimeout(() => {
  console.error('Browser test timed out', stderr)
  socket?.close()
  chrome.kill()
  process.exit(1)
}, 210_000)

async function chromePort() {
  for (let attempt = 0; attempt < 80; attempt++) {
    try { return (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\s/)[0] }
    catch { await pause(150) }
  }
  throw new Error('Chrome debugging port unavailable. ' + stderr)
}

try {
  const port = await chromePort()
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let id = 0
  const waiting = new Map()
  const errors = []
  const remoteRequests = []
  let pendingRouteChunk
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Fetch.requestPaused') pendingRouteChunk = message.params.requestId
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails)
    if (message.method === 'Network.requestWillBeSent') {
      const url = message.params.request.url
      if (/^https?:/.test(url) && !url.startsWith(origin + '/')) remoteRequests.push(url)
    }
    if (!message.id) return
    const handlers = waiting.get(message.id)
    waiting.delete(message.id)
    if (message.error) handlers.reject(new Error(JSON.stringify(message.error)))
    else handlers.resolve(message.result)
  }
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      waiting.set(++id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async function evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  async function expect(expression, label = expression) {
    for (let attempt = 0; attempt < 55; attempt++) {
      if (await evaluate(expression).catch(() => false)) return
      await pause(100)
    }
    const state = await evaluate(`({ path: location.href, heading: document.querySelector('h1')?.textContent,
      focused: document.activeElement?.outerHTML.slice(0, 280), menu: document.querySelector('#store-navigation')?.className,
      width: document.documentElement.scrollWidth, viewport: innerWidth })`)
    throw new Error(label + ' failed: ' + JSON.stringify(state))
  }
  async function open(path, title) {
    const outcome = await call('Page.navigate', { url: origin + path })
    assert.equal(outcome.errorText, undefined)
    await expect('document.body?.innerText.includes(' + JSON.stringify(title) + ')', path + ' renders ' + title)
  }
  const onRoute = (path) => expect('location.pathname + location.search === ' + JSON.stringify(path), 'Navigation to ' + path)
  const includes = (text) => expect('document.body.innerText.includes(' + JSON.stringify(text) + ')')
  async function click(selector) {
    const target = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await expect('!!' + target, 'Element ' + selector)
    await evaluate(target + '.click()')
  }
  async function clickText(selector, text) {
    const target = 'Array.from(document.querySelectorAll(' + JSON.stringify(selector) + ')).find(el => el.textContent.includes(' + JSON.stringify(text) + '))'
    await expect('!!' + target, 'Control ' + text)
    await evaluate(target + '.click()')
  }
  async function field(selector, value) {
    await expect('!!document.querySelector(' + JSON.stringify(selector) + ')', 'Field ' + selector)
    await evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)});
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    })()`)
  }
  async function labelExceptionForm(label, name) {
    const match = `[...document.querySelectorAll('.exception-detail form button')].find(button => button.textContent === ${JSON.stringify(label)})`
    await expect(`!!(${match})`, 'Exception form ' + label)
    await evaluate(`(${match}).form.setAttribute('data-exception-form', ${JSON.stringify(name)})`)
  }
  const unlock = () => completePreviewMfa({ expect, evaluate, clickText, field })
  async function selectWorkspaceFixture(label) {
    const name = label === 'Open administrator preview' ? 'Organization Administrator'
      : label === 'Open staff preview' ? 'Staff' : label.replace(/^Open /, '').replace(/ fixture$/, '')
    await expect(`[...document.querySelectorAll('.workspace-role-card strong')].some(element => element.textContent === ${JSON.stringify(name)})`)
    await evaluate(`[...document.querySelectorAll('.workspace-role-card strong')].find(element => element.textContent === ${JSON.stringify(name)}).closest('a').click()`)
    await expect(`document.querySelector('#fixture-title').textContent === ${JSON.stringify(name)} && !document.querySelector('.admin.app-shell')`)
    await click('.workspace-confirm input')
    await clickText('.workspace-login-card button', 'Sign in to preview')
  }
  async function switchWorkspace(label) {
    const path = await evaluate('location.pathname + location.search')
    const next = path.startsWith('/admin/login') ? new URLSearchParams(new URL(path, origin).search).get('next') ?? '/admin' : path
    const signIn = '/admin/login?' + new URLSearchParams({ next })
    await evaluate('history.replaceState(null, "", ' + JSON.stringify(signIn) + '); dispatchEvent(new PopStateEvent("popstate", { state: history.state }))')
    await selectWorkspaceFixture(label)
  }
  async function chooseAdministrator() {
    await switchWorkspace('Open administrator preview')
    await unlock()
  }
  const viewport = (width, height = 900) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  const changeRoute = async (path) => {
    await evaluate('history.pushState(null, "", ' + JSON.stringify(path) + '); dispatchEvent(new PopStateEvent("popstate", {state: history.state}))')
    await expect('location.pathname === ' + JSON.stringify(new URL(path, origin).pathname))
    await pause(130)
  }
  async function confirmCustomer(id = 'fixture-payment-owner') {
    await field('.auth-form select[name=fixture]', id)
    await click('.auth-form [name=confirmed]')
    await clickText('.auth-form button[type=submit]', 'Sign in to customer preview')
  }
  async function switchCustomer(id) {
    const next = await evaluate('location.pathname + location.search')
    await changeRoute('/login?' + new URLSearchParams({ next }))
    await confirmCustomer(id)
    await onRoute(next)
  }
  async function screenshot(name) {
    await evaluate('document.fonts.ready.then(() => Promise.all([...document.images].map(image => {image.loading = "eager";return image.decode().catch(() => {})}))).then(() => scrollTo(0, 0))')
    const { cssContentSize } = await call('Page.getLayoutMetrics')
    const { data } = await call('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 },
    })
    await writeFile(join(screenshots, name + '.png'), Buffer.from(data, 'base64'))
  }

  await call('Page.enable')
  await call('Runtime.enable')
  await call('Emulation.setFocusEmulationEnabled', { enabled: true })
  await call('Network.enable')
  const blockedUrls = ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*']
  await call('Network.setBlockedURLs', { urls: blockedUrls })
  await mkdir(screenshots, { recursive: true })
  await viewport(320)
  await open('/checkout', 'Sign in as a verified fictional customer to continue')
  await expect('location.pathname === "/login" && !document.querySelector(".checkout-page")')
  await open('/cart', 'Your bag is waiting')
  await expect(
    'document.querySelector("main h1")?.textContent === "Your bag is waiting" && document.querySelectorAll("main h1").length === 1',
    'The empty bag exposes one page-level heading on a direct load',
  )
  await viewport(1440)
  await open('/', 'Your bias called')
  if (process.env.KPH_TEST_ROUTE_CHUNKS === '1') {
    const resources = 'performance.getEntriesByType("resource").map(entry => new URL(entry.name).pathname)'
    await expect(`${resources}.some(path => path.includes('/assets/StorefrontRoutes-') && path.endsWith('.js')) && !${resources}.some(path => path.includes('/assets/AdminRoutes-'))`,
      'A cold storefront load requests its own route assets')
    await call('Fetch.enable', { patterns: [{ urlPattern: origin + '/assets/AdminRoutes-*.js' }] })
    await call('Page.navigate', { url: origin + '/admin/login' })
    await expect('document.querySelector("[role=status]")?.textContent === "Loading page…"', 'Route loading state is announced')
    for (let attempt = 0; attempt < 50 && !pendingRouteChunk; attempt++) await pause(50)
    assert.ok(pendingRouteChunk, 'Chrome intercepted the workspace route chunk')
    await call('Network.setBlockedURLs', { urls: [...blockedUrls, origin + '/assets/AdminRoutes-*.js'] })
    await call('Fetch.failRequest', { requestId: pendingRouteChunk, errorReason: 'Failed' })
    await call('Fetch.disable')
    await includes('Page unavailable')
    await call('Network.setBlockedURLs', { urls: blockedUrls })
    await click('.route-message button')
    await includes('Workspace sign-in')
    await expect(`${resources}.some(path => path.includes('/assets/AdminRoutes-') && path.endsWith('.js')) && !${resources}.some(path => path.includes('/assets/StorefrontRoutes-'))`,
      'Reload recovers the workspace without requesting storefront route assets')
    await open('/', 'Your bias called')
    console.log('Built route loading, asset isolation, and retry after a failed workspace chunk passed')
  }
  await expect('document.fonts.ready.then(() => [...document.fonts].some(f => f.family.includes("Storefront DM Sans") && f.status === "loaded") && [...document.fonts].some(f => f.family.includes("Storefront Syne") && f.status === "loaded"))', 'Both bundled storefront fonts load')
  await expect('document.querySelector(".hero img").naturalWidth > 0', 'Reference hero imagery loaded')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await expect('document.activeElement.classList.contains("skip-link") && getComputedStyle(document.activeElement).outlineStyle !== "none"', 'Keyboard skip link and visible focus')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await expect('document.activeElement.id === "main-content" && location.hash === "#main-content"', 'Skip link moves keyboard focus into the storefront')
  await evaluate('document.activeElement.blur()')
  await screenshot('home-desktop-1440')
  await click('.cat-albums')
  await onRoute('/shop?category=albums')
  await expect('document.querySelectorAll(".shop-grid .product-card").length === 2', 'Albums filter')
  await expect(`(() => {
    const count = document.querySelector('.filters button.active span');
    const channels = color => color.match(/[\\d.]+/g).map(Number);
    const luminance = rgb => rgb.map(value => value / 255)
      .reduce((l, s, i) => l + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4), 0);
    const layers = [];
    for (let element = count; element; element = element.parentElement) {
      layers.unshift(channels(getComputedStyle(element).backgroundColor));
    }
    const background = luminance(layers.reduce((underneath, [r, g, b, alpha = 1]) =>
      [r, g, b].map((channel, i) => channel * alpha + underneath[i] * (1 - alpha)), [255, 255, 255]));
    const text = luminance(channels(getComputedStyle(count).color).slice(0, 3));
    return (background + 0.05) / (text + 0.05) >= 4.5;
  })()`, 'Selected filter count meets the normal-text contrast target')
  await field('select[aria-label="Artist"]', 'ENHYPEN')
  await expect('document.querySelectorAll(".shop-grid .product-card").length === 1', 'Artist filter')
  await field('input[aria-label="Search products"]', 'no-such-artist')
  await includes('No matches found')
  await clickText('.empty button', 'Clear filters')
  await expect('document.querySelectorAll(".shop-grid .product-card").length === 6', 'Clear filters')
  await field('input[aria-label="Search products"]', 'kph-0001 enhypen')
  await expect('document.querySelectorAll(".shop-grid .product-card").length === 1 && document.querySelector(".shop-grid .product-card").innerText.includes("Daydream")', 'Search combines SKU and artist terms')
  await clickText('.listing-tools button', 'Clear filters')
  await field('select[aria-label="Sort products"]', 'Price: low to high')
  await expect('document.querySelector(".shop-grid .product-card").innerText.includes("Born Pink")', 'Price sort')
  await screenshot('shop-desktop-1440')
  await evaluate('history.back()')
  await onRoute('/shop')
  await evaluate('history.forward()')
  await onRoute('/shop?sort=Price%3A+low+to+high')
  await click('.product-image[href="/products/daydream"]')
  await onRoute('/products/daydream')
  await includes('ROMANCE : UNTOLD')
  await click('.breadcrumb')
  await onRoute('/shop?sort=Price%3A+low+to+high')
  await click('.product-image[href="/products/daydream"]')
  await onRoute('/products/daydream')
  await click('.detail-wishlist')
  await expect('document.querySelector(".detail-wishlist").getAttribute("aria-pressed") === "true"', 'Product wishlist state is announced')
  await click('.detail-wishlist')
  await screenshot('product-desktop-1440')
  await clickText('.buy-row .btn', 'Add to bag')
  await click('[aria-label="Increase quantity"]')
  await clickText('.option-row button', 'White Midnight')
  await expect('document.querySelector(".option-row [aria-pressed=true]").innerText === "White Midnight"', 'Variant selection')
  await expect('document.querySelector(".buy-row .quantity b").textContent === "1"', 'Variant change resets quantity')
  await clickText('.buy-row .btn', 'Add to bag')
  await click('.cart-button')
  await onRoute('/cart')
  await expect('document.querySelectorAll(".cart-item").length === 2', 'Two different variants')
  await click('[aria-label="Increase Blue Noon quantity"]')
  await expect('document.querySelector(".cart-button").getAttribute("aria-label").includes("3 items")', 'Quantity change')
  await call('Page.reload')
  await expect('document.querySelectorAll(".cart-item").length === 2 && document.querySelector(".cart-button").getAttribute("aria-label").includes("3 items")', 'Cart persists after refresh')
  await click('[aria-label="Remove White Midnight from bag"]')
  await expect('document.querySelectorAll(".cart-item").length === 1', 'Variant removal')
  await field('input[aria-label="Voucher code"]', 'HAVEN10')
  await clickText('.voucher button', 'Apply')
  await includes('10% sample discount applied')
  await screenshot('bag-desktop-1440')
  await click('a[href="/checkout"]')
  await includes('Sign in as a verified fictional customer to continue')
  await expect('location.pathname === "/login" && !document.querySelector(".checkout-page")')
  await click('.auth-switch a')
  await onRoute('/register?next=%2Fcheckout')
  await click('.auth-switch a')
  await onRoute('/login?next=%2Fcheckout')
  await expect('new URLSearchParams(location.search).get("next") === "/checkout"', 'Registration keeps checkout return')
  await confirmCustomer('kai')
  await includes('Verify your email address before continuing')
  await expect('location.pathname === "/login" && !document.querySelector(".checkout-page")')
  await field('.auth-form select[name=fixture]', 'fixture-payment-owner')
  await expect('!document.querySelector(".auth-form [name=confirmed]").checked', 'A new account requires its own confirmation')
  await confirmCustomer()
  await onRoute('/checkout')
  await expect('document.querySelector(".cart-button").getAttribute("aria-label").includes("2 items")', 'Guest bag survives unverified and verified sign-in')
  await clickText('.checkout-layout button[type=submit]', 'Continue to payment')
  await includes('Please complete all required')
  await clickText('.method-grid button', 'Store pickup')
  await field('[name=name]', 'Haven Demo Fan')
  await field('[name=phone]', '09000000000')
  await expect('JSON.stringify([...document.querySelectorAll("[name=branch] option")].map(option => option.value)) === JSON.stringify(["", "Bacolod", "Talisay", "Silay"])', 'Only three approved pickup branches')
  await expect('document.querySelector("[name=branch]").value === ""', 'Pickup starts with no default branch')
  await field('[name=branch]', 'Talisay')
  await field('[name=branch]', 'Silay')
  await field('[name=branch]', 'Bacolod')
  await field('[name=date]', '2026-12-20')
  await screenshot('checkout-desktop-1440')
  await clickText('.checkout-layout button[type=submit]', 'Continue to payment')
  await onRoute('/payment')
  await clickText('.payment-methods button', 'Bank transfer')
  await clickText('.upload-box button', 'Choose demo file')
  await includes('sample-proof.pdf')
  await clickText('.simulation-actions button', 'Simulate failure')
  await includes('Payment failed')
  await clickText('.payment-methods button', 'Cash on Pickup')
  await screenshot('payment-desktop-1440')
  await clickText('.payment-layout button', 'Review order')
  await expect('document.querySelector(".review-summary").innerText.includes("Bacolod Branch")', 'Checkout details carried into review')
  await clickText('.payment-layout button', 'Preview order confirmation')
  await onRoute('/order-confirmation')
  await includes('No order, payment, or email was sent.')
  const pickupReference = await evaluate('document.querySelector(".order-reference b").textContent')
  await clickText('.confirmation-card button', 'Track this order')
  await includes('Pickup at Bacolod Branch')
  await switchCustomer('different-fixture-owner')
  await includes('We couldn’t find that reference for your account')
  await switchCustomer('fixture-payment-owner')
  await includes('Pickup at Bacolod Branch')
  await clickText('.policy-strip button', 'Cancel order')
  await expect('document.querySelector("dialog").open', 'Cancellation dialog opens')
  await clickText('dialog button', 'Cancel sample order')
  await includes('This order has been cancelled')
  await changeRoute('/account/orders')
  await includes('Pickup at Bacolod Branch')
  const pickupDetails = '/admin/orders?order=' + encodeURIComponent(pickupReference)
  await changeRoute('/admin/login?' + new URLSearchParams({ next: pickupDetails }))
  await selectWorkspaceFixture('Open administrator preview')
  await unlock()
  await includes('Order ' + pickupReference)
  await includes('Bacolod')
  await switchWorkspace('Open staff preview')
  await expect(`!document.querySelector('[aria-label="Open order ${pickupReference}"]')`, 'Talisay Staff cannot see Bacolod pickup')
  await switchWorkspace('Open Bacolod Staff fixture')
  await includes('Order ' + pickupReference)
  await includes('Bacolod')
  await changeRoute('/login')
  await includes('Welcome back')
  await expect('![...document.querySelectorAll(".auth-form button")].some(button => /Google|reset email/i.test(button.textContent))',
    'Unavailable identity services are described without inactive buttons')
  await screenshot('login-desktop-1440')
  await click('.auth-recovery summary')
  await includes('no recovery email is sent')
  await click('.auth-switch a')
  await onRoute('/register')
  await includes('Join Kpop Haven')
  await field('[name=name]', 'Haven Demo Fan')
  await field('[name=email]', 'fan@example.com')
  await field('[name=phone]', '09000000000')
  await field('[name=password]', 'short')
  await clickText('.auth-form button[type=submit]', 'Preview registration')
  await includes('Use at least eight characters')
  await click('.auth-password-toggle')
  await expect('document.querySelector("[name=password]").type === "text"')
  await click('.auth-password-toggle')
  await expect('document.querySelector("[name=password]").type === "password"')
  await field('[name=password]', 'demo-only-pass')
  await clickText('.auth-form button[type=submit]', 'Preview registration')
  await includes('Form preview complete')
  console.log('Desktop shopping, checkout, payment and tracking flows passed')

  await changeRoute('/cart')
  await click('[aria-label="Remove Blue Noon from bag"]')
  await changeRoute('/products/army-bomb')
  await clickText('.buy-row .btn', 'Add to bag')
  await click('.cart-button')
  await onRoute('/cart')
  await field('input[aria-label="Voucher code"]', 'HAVEN10')
  await clickText('.voucher button', 'Apply')
  await click('a[href="/checkout"]')
  await clickText('.method-grid button', 'Delivery')
  await field('[name=name]', 'Haven Demo Fan')
  await field('[name=phone]', '09000000000')
  await field('[name=street]', '24 Example Street')
  await field('[name=barangay]', 'Fictional Barangay')
  const sample = '.checkout-layout select:not([name])'
  await field(sample, 'talisay-cebu')
  await field('[name=postal]', '6115')
  await includes('The city, province and postal code do not match')
  await expect('document.querySelector("[name=courier]").disabled', 'Conflicting address blocks delivery')
  await field(sample, 'bacolod')
  await field('[name=courier]', 'haven')
  await includes('Standard shipping waiver')
  await includes('Heavy parcel surcharge')
  await includes('Oversized parcel surcharge')
  await expect('document.querySelector(".checkout-summary .summary-total b").textContent === "₱2,726"', 'Discounted shipping total excludes standard fee, retains both surcharges')
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width)
    await expect('document.documentElement.scrollWidth <= innerWidth', 'Delivery checkout fits at ' + width)
  }
  await viewport(390)
  await screenshot('delivery-checkout-mobile-390')
  await viewport(1440)
  await clickText('.checkout-layout button[type=submit]', 'Continue to payment')
  await onRoute('/payment')
  await clickText('.payment-methods button', 'Cash on Delivery')
  await expect('document.querySelector(".payment-methods button[aria-pressed=true]").innerText.includes("Cash on Delivery")', 'Eligible COD and selected mode reach payment')
  await clickText('.payment-layout button', 'Review order')
  await clickText('.payment-layout button', 'Preview order confirmation')
  await includes('Haven local delivery')
  await clickText('.confirmation-card button', 'Track this order')
  await includes('Accepted rate version 1')
  const trackPath = await evaluate('location.pathname + location.search')
  await clickText('.tracking-card a', 'Open delivery management preview')
  await expect('!!document.querySelector(".workspace-login, .admin.app-shell, .security-preview")')
  await chooseAdministrator()
  await includes('Delivery management')
  await switchWorkspace('Open staff preview')
  await includes('available in the administrator preview')
  await expect(`!document.querySelector('.delivery-settings') && !document.querySelector('nav a[href="/admin/delivery"]')`, 'Staff has no delivery write interface')
  await chooseAdministrator()
  await field('[name=local-fee]', '100.50')
  await click('[name=local-cod]')
  await clickText('.delivery-settings button', 'Add delivery service')
  await field('[name=service-name-3]', 'Test delivery service')
  await clickText('.delivery-settings button', 'Publish preview version')
  await includes('Version 2 published')
  await includes('Shipping ₱125 · Accepted rate version 1')
  await field('[name=tracking]', 'IN-HOUSE-DEMO-01')
  await clickText('.delivery-shipments button', 'Mark as dispatched')
  await includes('IN-HOUSE-DEMO-01')
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width)
    await expect('document.documentElement.scrollWidth <= innerWidth', 'Delivery management fits at ' + width)
  }
  await viewport(390)
  await screenshot('delivery-admin-mobile-390')
  await viewport(1440)
  await screenshot('delivery-admin-desktop-1440')
  await clickText('.delivery-shipments button', 'Mark as delivered')
  await clickText('.delivery-shipments a', 'Open customer tracking preview')
  await onRoute(trackPath)
  await includes('Delivered')
  await includes('IN-HOUSE-DEMO-01')
  await screenshot('delivery-tracking-desktop-1440')
  await changeRoute('/checkout')
  await field('[name=name]', 'Haven Demo Fan')
  await field('[name=phone]', '09000000000')
  await field('[name=street]', '24 Example Street')
  await field('[name=barangay]', 'Fictional Barangay')
  await field(sample, 'bacolod')
  await field('[name=courier]', 'express')
  await includes('₱100.5')
  await clickText('.checkout-layout button[type=submit]', 'Continue to payment')
  await onRoute('/payment')
  await expect('[...document.querySelectorAll(".payment-methods button")].find(row => row.textContent.includes("Cash on Delivery")).disabled', 'Published zone policy disables COD')
  await clickText('.payment-layout button', 'Review order')
  await clickText('.payment-layout button', 'Preview order confirmation')
  await includes('J&T Express')
  await clickText('.confirmation-card button', 'Track this order')
  await includes('Accepted rate version 2')
  console.log('Delivery validation, waived standard shipping, surcharges, COD, Admin versions, in-house and courier tracking passed')

  const routes = [
    ['/', 'Your bias called'], ['/shop', 'Find your next favorite'], ['/products/daydream', 'ROMANCE : UNTOLD'],
    ['/cart', 'Almost yours'], ['/checkout', 'How should we get it to you'], ['/payment', 'Choose how to pay'],
    ['/login', 'Welcome back'], ['/register', 'Join Kpop Haven'], ['/account/profile', 'Profile details'],
    ['/account/addresses', 'Saved addresses'], ['/account/orders', 'Order history'], ['/track-order', 'Follow your haul'],
    ['/help', 'How can we help'], ['/order-confirmation', 'No order preview to confirm'],
  ]
  const overflows = []
  for (const width of [320, 375, 390, 768, 1024, 1440]) {
    await viewport(width)
    for (const [path, title] of routes) {
      await changeRoute(path)
      await includes(title)
      const overflow = await evaluate('Math.max(0, document.documentElement.scrollWidth - innerWidth)')
      if (overflow) {
        const wideElements = await evaluate('[...document.querySelectorAll("main *, footer *, header *")].filter(el => el.getBoundingClientRect().right > innerWidth + 1 && el.clientWidth).slice(0, 10).map(el => el.getAttribute("class") || el.tagName)')
        overflows.push({ width, path, overflow, wideElements })
      }
    }
    console.log(width + 'px: checked ' + routes.length + ' storefront routes')
  }
  assert.deepEqual(overflows, [], 'Horizontal overflow')
  await viewport(320, 568)
  await open('/', 'Your bias called')
  await expect(`Array.from(document.querySelectorAll('.header-actions .btn-icon')).every(button => {
    const rect = button.getBoundingClientRect(); return rect.width >= 24 && rect.height >= 24 && rect.right <= innerWidth;
  })`, 'Small-mobile header controls fit and meet the minimum target size')
  await screenshot('home-mobile-320')
  await click('[aria-label="Open shop menu"]')
  await expect('document.activeElement.closest("#store-navigation") !== null', 'Small-mobile menu receives focus')
  await evaluate('document.querySelector(".header-actions a").focus()')
  await expect('!document.querySelector("#store-navigation").classList.contains("open")', 'Menu closes when focus leaves it')
  await open('/shop', 'Find your next favorite')
  await screenshot('shop-mobile-320')
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await expect(`matchMedia('(prefers-reduced-motion: reduce)').matches &&
    parseFloat(getComputedStyle(document.querySelector('.product-image img')).transitionDuration) < 0.001`, 'Reduced motion disables the product image transition')
  await call('Emulation.setEmulatedMedia', { features: [] })
  await viewport(768)
  await open('/', 'Your bias called')
  await click('[aria-label="Open shop menu"]')
  await expect(`document.activeElement.textContent === 'New & trending' &&
    [...document.querySelectorAll('#store-navigation a')].some(link => link.textContent === 'Apparel' && link.offsetWidth > 0)`, 'Tablet menu exposes the main categories')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await expect('document.activeElement.getAttribute("aria-expanded") === "false"', 'Tablet menu restores focus')
  await viewport(390)
  await open('/', 'Your bias called')
  await screenshot('home-mobile-390')
  await click('[aria-label="Open shop menu"]')
  await expect('document.activeElement.textContent === "New & trending"', 'Mobile menu receives focus')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await expect('document.activeElement.textContent === "Albums" && getComputedStyle(document.activeElement).outlineStyle !== "none"', 'Keyboard navigation in the mobile menu')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await expect('document.activeElement.getAttribute("aria-expanded") === "false"', 'Escape closes menu and restores focus')
  await click('[aria-label="Open shop menu"]')
  await click('#store-navigation a[href="/shop?category=lightsticks"]')
  await onRoute('/shop?category=lightsticks')
  await field('select[aria-label="Category"]', 'pre-orders')
  await expect('document.querySelector(".shop-grid").innerText.includes("TOMORROW")', 'Mobile category selection')
  await changeRoute('/shop')
  await includes('6 items')
  await screenshot('shop-mobile-390')
  await open('/products/daydream', 'ROMANCE : UNTOLD')
  await screenshot('product-mobile-390')
  await open('/cart', 'Almost yours')
  await screenshot('bag-mobile-390')
  await open('/checkout', 'How should we get it to you')
  await screenshot('checkout-mobile-390')
  await open('/account', 'Hi, Haven bestie')
  await click('.account-nav a[href="/account/profile"]')
  await onRoute('/account/profile')
  await includes('Profile details')
  await field('.profile-editor input', 'Preview Fan')
  await clickText('.profile-editor button[type=submit]', 'Save profile')
  await includes('Sample profile updated')
  await click('.account-nav a[href="/account/addresses"]')
  await onRoute('/account/addresses')
  await includes('Saved addresses')
  await screenshot('account-mobile-390')
  await click('.account-nav a[href="/account/orders"]')
  await includes('Order history')
  await open('/track-order', 'Follow your haul')
  await clickText('.policy-strip button', 'Cancel order')
  await expect('document.querySelector("dialog").open && document.querySelector("dialog").getBoundingClientRect().width < innerWidth', 'Mobile dialog fits the viewport')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await expect('!document.querySelector("dialog").open', 'Escape dismisses the mobile dialog')
  await open('/products/not-a-product', 'Product unavailable')
  await clickText('.empty button', 'Back to shop')
  await onRoute('/shop')
  await open('/admin', 'Administrative Dashboard')
  await expect('getComputedStyle(document.querySelector(".admin-sidebar")).backgroundColor === "rgb(23, 19, 30)"', 'Admin styling remains scoped')
  await open('/admin/reports/sales', 'Sales report')
  await open('/admin/login', 'Workspace sign-in')
  await open('/no-page', 'Page not found')
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width)
    for (const [path, title] of [
      ['/help', 'Contact support'], ['/help/inquiry', 'Guest inquiry'],
      ['/account/support', 'My support tickets'], ['/account/support/new', 'New support ticket'],
      ['/account/support/DEMO-001', 'Pickup availability for a sample order'],
    ]) {
      await changeRoute(path)
      await includes(title)
      await expect('document.documentElement.scrollWidth <= innerWidth', path + ' fits at ' + width + 'px')
    }
  }
  await viewport(390)
  await open('/help', 'Contact support')
  await click('a[href="/help/inquiry"]')
  await onRoute('/help/inquiry')
  await expect('document.querySelectorAll("#support-category option").length === 5 && !document.querySelector("#support-queue")')
  await click('form[aria-label="Guest inquiry form"] button[type=submit]')
  await expect('document.activeElement.id === "support-category" && document.querySelector("#support-category").getAttribute("aria-invalid") === "true"')
  await includes('Review the highlighted fields')
  await field('#support-category', 'general')
  await field('#support-subject', 'Guest example')
  await field('#support-description', 'A fictional question about the sample storefront.')
  await click('form[aria-label="Guest inquiry form"] button[type=submit]')
  await includes('Preview inquiry received')
  await includes('DEMO-101')
  await expect('!document.querySelector("a[href*=DEMO-101]")')
  await click('a[href="/help"].btn')
  await click('.support-entry a[href="/account/support"]')
  await includes('Pickup availability for a sample order')
  await expect('!document.querySelector(".support-list a[href$=DEMO-002], .support-list a[href$=DEMO-101]")')
  await click('a[href="/account/support/new"]')
  await expect('document.querySelectorAll("#support-category option").length === 11')
  await field('#support-category', 'payment')
  await field('#support-queue', 'Silay')
  await field('#support-subject', 'Fictional payment question')
  await field('#support-description', 'A fictional question about the sample payment display.')
  await click('form[aria-label="Support ticket form"] button[type=submit]')
  await onRoute('/account/support/DEMO-102')
  await includes('Fictional payment question')
  await includes('Silay')
  await changeRoute('/account/support/DEMO-004')
  await clickText('.support-actions button', 'Confirm resolution')
  await expect('document.querySelector(".support-status")?.textContent === "Closed"')
  await clickText('form.support-conversation button', 'Submit support feedback')
  await includes('Select a rating from one to five stars.')
  await click('input[name="support-rating"][value="5"]')
  await clickText('form.support-conversation button', 'Submit support feedback')
  await includes('Your support rating of 5 out of 5 was saved.')
  await clickText('.support-actions button', 'Reopen ticket')
  await includes('Enter a reason from one to 300 characters.')
  await field('.support-actions label.support-field input', 'Fictional follow-up after closure')
  await clickText('.support-actions button', 'Reopen ticket')
  await expect('document.querySelector(".support-status")?.textContent === "Reopened"')
  await includes('Fictional follow-up after closure')
  await changeRoute('/account/support/DEMO-002')
  await includes('Ticket unavailable')
  await expect('!document.body.innerText.includes("Sample album version availability")')
  await open('/account/support', 'My support tickets')
  await includes('Pickup availability for a sample order')
  await expect('!document.body.innerText.includes("Fictional payment question")', 'Ticket preview state clears on reload')
  await expect('document.querySelector(".support-list li")?.textContent.includes("1 unread")', 'Unread customer reply is visible in history')
  await click('.support-list a[href="/account/support/DEMO-001"]')
  await includes('Please confirm which pickup queue')
  await expect('!document.querySelector(".support-note-label") && !document.body.innerText.includes("Fictional handoff")', 'Private note is excluded from the customer thread')
  await expect('document.querySelector("#support-message").labels[0].textContent.includes("Write a reply")')
  await evaluate('document.querySelector("#support-message").focus()')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
  await expect('document.activeElement.id === "support-files" && getComputedStyle(document.activeElement).outlineStyle !== "none"', 'Keyboard reaches labeled evidence picker with visible focus')
  await clickText('form[aria-label="Ticket message composer"] button', 'Send reply')
  await includes('Enter a message before sending.')
  await evaluate(`(() => {
    const originalCreate = URL.createObjectURL.bind(URL), originalRevoke = URL.revokeObjectURL.bind(URL);
    window.ticketUrls = { made: [], released: [] };
    URL.createObjectURL = file => { const url = originalCreate(file); ticketUrls.made.push(url); return url };
    URL.revokeObjectURL = url => { ticketUrls.released.push(url); originalRevoke(url); };
    window.chooseTicketFiles = (...files) => {
      const transfer = new DataTransfer();
      files.forEach(file => transfer.items.add(file));
      const input = document.querySelector('#support-files');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    chooseTicketFiles(new File(['%PDF-'], 'disguised.png', { type:'application/pdf' }));
  })()`)
  await includes('file type does not match')
  await evaluate(`window.sampleTicketImage = () => new File([
    Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII='), char => char.charCodeAt(0))
  ], 'fictional.png', { type:'image/png' }); chooseTicketFiles(sampleTicketImage())`)
  await click('button[aria-label="Preview fictional.png"]')
  await expect('document.querySelector(".support-media")?.src.startsWith("blob:") && ticketUrls.made.length === 1', 'Selected image uses a local temporary URL')
  await click('button[aria-label="Remove fictional.png"]')
  await expect('!document.querySelector(".support-media") && ticketUrls.released.includes(ticketUrls.made[0])', 'Removing a draft file revokes its URL')
  await evaluate('chooseTicketFiles(sampleTicketImage())')
  await expect(`!!document.querySelector('[aria-label="Selected files"]')`)
  await field('#support-message', 'A fictional follow-up from the customer preview.')
  await clickText('form[aria-label="Ticket message composer"] button', 'Send reply')
  await includes('A fictional follow-up from the customer preview.')
  await includes('Reply added to the ticket.')
  await click('button[aria-label="Preview fictional.png"]')
  await expect('ticketUrls.made.length === 2 && !!document.querySelector(".support-media")', 'Posted attachment preview opens on demand')
  await click('.support-page a[href="/account/support"]')
  await includes('My support tickets')
  await expect('ticketUrls.released.length === ticketUrls.made.length && !document.querySelector(".support-list li")?.textContent.includes("unread")',
    'Leaving the thread releases media URLs and clears read indicators')
  await changeRoute('/help/inquiry')
  await includes('Guest inquiry')
  await expect('!document.querySelector("input[type=file], .support-conversation")', 'Guest form has no attachments or thread')
  console.log('Customer conversation privacy, unread state, keyboard, file validation and object URL cleanup passed')
  console.log('20 responsive support route checks and guest validation, fictional owner access, submission, status and refresh passed')
  await open('/account/payment-verification', 'Payment verification preview')
  const sampleOrder = '.account-section > label select'
  const proofForm = 'form[aria-label="Fictional payment proof"]'
  await expect(`[...document.querySelectorAll('${sampleOrder} option')].map(option => option.value).join(',') === 'PAY-DEMO-101,PAY-DEMO-103'`, 'Payment history is scoped to the sample customer')
  await field(sampleOrder, 'PAY-DEMO-103')
  await includes('No proof has been submitted')
  await clickText(proofForm + ' button', 'Submit fictional payment proof')
  await includes('Review the highlighted proof fields.')
  await expect(`document.activeElement.id === 'payment-proof-method'`)
  await field('#payment-proof-method', 'gcash')
  await includes('Fictional instructions only')
  const manila = await evaluate('new Date(Date.now() + 8 * 3600000 - 60000).toISOString().slice(0,16)')
  for (let submission = 1; submission <= 2; submission++) {
    await field('#payment-proof-method', 'gcash')
    await field('#payment-proof-reference', 'DEMO BROWSER PAYMENT')
    await field('#payment-proof-sender', 'Fictional Browser Payer')
    await field('#payment-proof-amount', '840')
    await field('#payment-proof-transferredAt', manila)
    await evaluate(`(() => {
      const files = new DataTransfer();
      files.items.add(new File(['%PDF-1.4'], 'sample-payment.pdf', {type: 'application/pdf'}));
      const input = document.querySelector('#payment-proof-file');
      input.files = files.files;
      input.dispatchEvent(new Event('change', {bubbles: true}));
    })()`)
    await includes('PDF preview')
    await clickText(proofForm + ' button', 'Submit fictional payment proof')
    await expect(`document.querySelectorAll('.account-section > details').length === ${submission}`)
    await includes('Receipt confirmation is still required.')
  }
  await includes('Earlier submission')
  await expect(`!document.body.innerText.includes('PAY-DEMO-102') && !document.body.innerText.includes('Possible reference reuse')`)
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width, 900)
    await expect('document.documentElement.scrollWidth <= innerWidth', 'Payment proof layout fits at ' + width)
  }
  console.log('Customer payment proof validation, evidence, resubmission history, privacy and responsive layouts passed')
  await viewport(1440)
  await changeRoute('/checkout')
  await clickText('.checkout-layout a', 'Try the stock reservation checkout preview')
  await onRoute('/checkout/reservations')
  await includes('My fictional reservations')
  while (await evaluate('[...document.querySelectorAll(".reservation-preview button")].some(row => row.textContent.startsWith("Remove "))')) {
    await clickText('.reservation-preview button', 'Remove ')
  }
  await field('.reservation-preview select:has(option[value="born-pink/holographic"])', 'born-pink/holographic')
  await clickText('.reservation-preview button', 'Add item')
  await field('.reservation-preview select:has(option[value="pickup"]):has(option[value="delivery"])', 'pickup')
  await field('[name=reservation-branch]', 'Bacolod')
  await field('[name="reservation-method"]', 'maya')
  await clickText('.reservation-preview button', 'Review stock and price')
  await includes('Cart, availability and price reviewed.')
  await clickText('.reservation-preview button', 'Place fictional reservation order')
  await includes('Temporary reservation created for RES-DEMO-1')
  await clickText('.reservation-preview button', 'Place fictional reservation order')
  await expect('document.querySelectorAll(".reservation-order").length === 1', 'Placement replay creates one order')
  await field('[name=reference]', 'DEMO-RES-ONE')
  await field('[name=amount]', '100.00')
  await clickText('.reservation-order button', 'Submit fictional receipt')
  await includes('Pending verification protection')
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width)
    await expect('document.documentElement.scrollWidth <= innerWidth', 'Reservation checkout fits at ' + width)
  }
  await viewport(390)
  await screenshot('reservation-checkout-mobile-390')
  await viewport(1440)
  await clickText('.reservation-preview a', 'Open reservation workspace preview')
  await onRoute('/admin/reservations')
  await includes('Pending verification protection')
  await switchWorkspace('Open staff preview')
  await includes('No reservations match these filters.')
  await expect('!document.querySelector(".reservation-order")', 'Staff in Talisay cannot see Bacolod reservation')
  await chooseAdministrator()
  await click('.reservation-order input[type=checkbox]')
  await clickText('.reservation-order button', 'Verify receipt')
  await includes('Verified partial payment protection')
  await clickText('.reservation-workspace button', 'Advance preview clock')
  await clickText('.reservation-workspace button', 'Run unpaid expiry preview')
  await includes('0 eligible reservations expired.')
  await includes('Expired partial payment · Administrator review')
  const extension = await evaluate('new Date(Date.now() + (72 + 8) * 3600000).toISOString().slice(0, 16)')
  await field('[name=reservation-review-reason]', 'Approved fictional extension')
  await field('[name=reservation-deadline]', extension)
  await clickText('.reservation-order button', 'Extend supplementary deadline')
  await includes('Supplementary deadline extended.')
  await clickText('.reservation-preview a', 'Open reservation checkout preview')
  await field('[name=reference]', 'DEMO-RES-TWO')
  await field('[name=amount]', '590.00')
  await clickText('.reservation-order button', 'Submit fictional receipt')
  await includes('Pending verification protection')
  await clickText('.reservation-preview a', 'Open reservation workspace preview')
  await click('.reservation-order input[type=checkbox]')
  await clickText('.reservation-order button', 'Verify receipt')
  await includes('Receipt verified. Confirm the reservation only after settlement clearance.')
  await expect(`[...document.querySelectorAll('.reservation-order button')].some(row => row.textContent === 'Confirm verified settlement' && !row.disabled)`, 'Verified receipts exactly cover the pickup total')
  await clickText('.reservation-order button', 'Confirm verified settlement')
  await includes('Reservation confirmed without deducting physical stock.')
  await clickText('.reservation-order button', 'Complete pickup and consume stock')
  await includes('Fictional physical stock deducted and reservation consumed.')
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width)
    await expect('document.documentElement.scrollWidth <= innerWidth', 'Reservation workspace fits at ' + width)
  }
  await screenshot('reservation-workspace-desktop-1440')
  await clickText('.reservation-preview a', 'Open reservation checkout preview')
  await switchCustomer('different-fixture-owner')
  await includes('This customer has no reservations.')
  console.log('Stock reservation checkout, scoped role reads, proof protection, Admin extension, settlement and consumption passed')
  while (await evaluate('[...document.querySelectorAll(".reservation-preview button")].some(row => row.textContent.startsWith("Remove "))')) {
    await clickText('.reservation-preview button', 'Remove ')
  }
  await field('.reservation-preview select:has(option[value="born-pink/holographic"])', 'born-pink/holographic')
  await clickText('.reservation-preview button', 'Add item')
  await field('[name=reservation-quantity-0]', '2')
  await field('[name=reservation-branch]', 'Bacolod')
  await field('[name=reservation-method]', 'cash_pickup')
  await click('[name=consolidate]')
  await includes('Pickup stays at Bacolod.')
  await clickText('.reservation-preview button', 'Review stock and price')
  await clickText('.reservation-preview button', 'Place fictional reservation order')
  await includes('Temporary reservation created for RES-DEMO-2')
  await clickText('.reservation-preview a', 'Open reservation workspace preview')
  await includes('No transfers match this view.')
  await clickText('.reservation-order button', 'Accept cash arrangement')
  await includes('Transfer request notification for Talisay and Bacolod Staff and Administrators.')
  await field('[name=transfer-reason]', 'Fictional source and destination coverage verified')
  await clickText('.transfer-card button', 'Approve transfer')
  await includes('RES-DEMO-2-V1-TALISAY · approved')
  await switchWorkspace('Open staff preview')
  await expect(`!Array.from(document.querySelectorAll('.transfer-card button')).some(button => button.textContent === 'Approve transfer')`, 'Staff does not approve transfers')
  await field('[name=send-0]', '2')
  await click('[name=verified]')
  await clickText('.transfer-card button', 'Dispatch transfer')
  await includes('Transfer dispatched into protected transit.')
  await switchWorkspace('Open Bacolod Staff fixture')
  await field('[name=accepted-0]', '1')
  await field('.transfer-card [name=notes]', 'First accepted unit')
  await clickText('.transfer-card button', 'Record inspected receipt')
  await includes('RES-DEMO-2-V1-TALISAY · partially received')
  await expect(`[...document.querySelectorAll('.reservation-order button')].find(button => button.textContent === 'Start consolidated preparation').disabled`, 'Incomplete consolidation blocks preparation')
  await field('[name=accepted-0]', '1')
  await field('.transfer-card [name=notes]', 'Final accepted unit')
  await clickText('.transfer-card button', 'Record inspected receipt')
  await includes('All confirmed items are at the destination')
  await clickText('.reservation-order button', 'Start consolidated preparation')
  await includes('Preparation started.')
  await clickText('.reservation-order button', 'Mark consolidated order ready')
  await includes('Order preparation complete.')
  await click('[name=pickup-cash]')
  await click('[name=pickup-verified]')
  await clickText('.reservation-order button', 'Complete pickup and consume stock')
  await includes('Pickup handoff RES-DEMO-2-HANDOFF')
  await includes('All required units handed over at Bacolod.')
  await expect(`!document.querySelector('[aria-label="Order consolidation"]').innerText.includes('Handoff blocked')`, 'Completed handoff clears the readiness warning')
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width)
    await expect('document.documentElement.scrollWidth <= innerWidth', 'Consolidation and transfer details fit at ' + width)
  }
  await screenshot('consolidated-transfer-desktop-1440')
  await clickText('.reservation-preview a', 'Open reservation checkout preview')
  await switchCustomer('fixture-payment-owner')
  await expect(`!document.body.innerText.includes('RES-DEMO-2-HANDOFF')`, 'Other owner cannot see the consolidated handoff')
  await switchCustomer('different-fixture-owner')
  await includes('Pickup handoff RES-DEMO-2-HANDOFF')
  await clickText('.reservation-order summary', 'In-app notifications and fictional email previews')
  await includes('Email preview for RES-DEMO-2')
  await expect(`!document.body.innerText.includes('RES-DEMO-2-V1-TALISAY')`, 'Customer tracking hides internal transfer references')
  console.log('Consolidated pickup, transfer approval and scoped dispatch, partial receiving, protected stock and owner tracking passed')
  await switchCustomer('fixture-payment-owner')
  await changeRoute('/admin/delivery-exceptions')
  await chooseAdministrator()
  await includes('Delivery and return queue')
  await clickText('summary', 'Record failed delivery attempt')
  const attemptForm = 'form:has([name=attempt-time])'
  await field(`${attemptForm} [name=reference]`, 'DEMO-BROWSER-ATTEMPT-1')
  await field(`${attemptForm} [name=reason]`, 'unavailable')
  await field(`${attemptForm} [name=evidence]`, 'DEMO-PRIVATE-ATTEMPT-1')
  await field(`${attemptForm} [name=courier]`, 'DEMO-COURIER-1')
  await field(`${attemptForm} [name=communication]`, 'Fictional customer contact recorded')
  await field(`${attemptForm} [name=next]`, 'Review proposed redelivery')
  await clickText(`${attemptForm} button`, 'Record attempt')
  await includes('Delivery Attempt Failed')
  await switchWorkspace('Open staff preview')
  await expect(`!document.querySelector('select[name=delivery-order] option[value=EX-DEMO-1]')`, 'Talisay Staff cannot see Bacolod deliveries')
  await chooseAdministrator()
  await field('select[name="delivery-order"]', 'EX-DEMO-1')
  await labelExceptionForm('Open investigation', 'investigation')
  await field('[data-exception-form="investigation"] [name=note]', 'Fictional investigation')
  await clickText('[data-exception-form="investigation"] button', 'Open investigation')
  await includes('Under Investigation')
  await clickText('.exception-preview a', 'Open customer delivery tracking preview')
  await includes('Your delivery issue is under review.')
  await expect(`!document.body.innerText.includes('DEMO-PRIVATE-ATTEMPT-1')`, 'Customer tracking hides the investigation evidence')
  await switchCustomer('different-fixture-owner')
  await expect(`!document.querySelector('select[name=tracked-exception] option[value=EX-DEMO-1]')`, 'Other fictional customer cannot select this order')
  await switchCustomer('fixture-payment-owner')
  await field('select[name=destination]', 'bacolod')
  await field('[name=recipient]', 'Demo authorized recipient')
  await clickText('.exception-preview button', 'Confirm redelivery details')
  await clickText('.exception-preview summary', 'Contact support about this order')
  await field('[name=description]', 'Please provide an update on my fictional failed delivery.')
  await clickText('.exception-preview button', 'Create linked support ticket')
  await includes('linked.')
  await clickText('.exception-preview a', 'Open ticket')
  await includes('Please provide an update on my fictional failed delivery.')
  await expect(`!document.body.innerText.includes('DEMO-PRIVATE-ATTEMPT-1')`, 'Linked support keeps investigation evidence private')
  await changeRoute('/admin/delivery-exceptions')
  await clickText('summary', 'Propose redelivery')
  const redelivery = 'form:has([name=cost])'
  await field(`${redelivery} [name=tracking]`, 'DEMO-REDELIVERY-1')
  await field(`${redelivery} [name=cost]`, '60')
  await field(`${redelivery} [name=note]`, 'Customer address confirmed')
  await clickText(`${redelivery} button`, 'Propose redelivery')
  await includes('Awaiting approval')
  await labelExceptionForm('Approve redelivery preview', 'redelivery-approval')
  await field('[data-exception-form="redelivery-approval"] [name=note]', 'Approve fictional redelivery')
  await field('[data-exception-form="redelivery-approval"] [name=evidence]', 'DEMO-APPROVE-1')
  await clickText('[data-exception-form="redelivery-approval"] button', 'Approve redelivery preview')
  await includes('Approved for preview')
  await clickText('summary', 'Record delivery confirmation')
  const deliveryConfirm = 'form:has([name=authorized])'
  await field(`${deliveryConfirm} [name=recipient]`, 'Demo authorized recipient')
  await click(`${deliveryConfirm} [name=authorized]`)
  await field(`${deliveryConfirm} [name=courier]`, 'DEMO-DELIVERED-1')
  await field(`${deliveryConfirm} [name=evidence]`, 'DEMO-POD-1')
  await clickText(`${deliveryConfirm} button`, 'Confirm fictional delivery')
  await includes('No fictional COD collections recorded.')
  await includes('Uncollected ₱1,460.00')
  await field('[name=delivery-order]', 'EX-DEMO-2')
  await clickText('summary', 'Record failed delivery attempt')
  await field(`${attemptForm} [name=reference]`, 'DEMO-BROWSER-ATTEMPT-2')
  await field(`${attemptForm} [name=reason]`, 'damage')
  await field(`${attemptForm} [name=evidence]`, 'DEMO-PROOF-2')
  await field(`${attemptForm} [name=courier]`, 'DEMO-COURIER-2')
  await field(`${attemptForm} [name=communication]`, 'Fictional parcel condition shared')
  await field(`${attemptForm} [name=next]`, 'Review return to sender')
  await clickText(`${attemptForm} button`, 'Record attempt')
  await clickText('summary', 'Authorize return to sender')
  const returnForm = 'form:has([name=return-0])'
  await field(`${returnForm} [name=tracking]`, 'DEMO-RTS-2')
  await field(`${returnForm} [name=note]`, 'Return to confirmed fulfillment branch')
  await clickText(`${returnForm} button`, 'Request return to sender')
  await includes('Return to Sender Requested')
  await labelExceptionForm('Record return dispatch', 'return-dispatch')
  await field('[data-exception-form="return-dispatch"] [name=note]', 'Return dispatched in fixture')
  await field('[data-exception-form="return-dispatch"] [name=evidence]', 'DEMO-RET-DISPATCH-2')
  await clickText('[data-exception-form="return-dispatch"] button', 'Record return dispatch')
  await includes('Returning to Branch')
  await clickText('summary', 'Record branch receipt')
  const receive = 'form:has([name=received])'
  for (const batch of [1, 2]) {
    await field(`${receive} [name=received]`, '1')
    await field(`${receive} [name=missing]`, '0')
    await field(`${receive} [name=note]`, `Receipt ${batch}`)
    await field(`${receive} [name=evidence]`, `DEMO-RECEIVED-${batch}`)
    await clickText(`${receive} button`, 'Record return receipt')
    if (batch === 1) await includes('Fictional action recorded.')
  }
  await includes('Returned — Awaiting Inspection')
  await clickText('summary', 'Inspect returned merchandise')
  const inspection = 'form:has([name=condition])'
  for (const [key, value] of Object.entries({ condition: 'One sealed and one damaged', accepted: '1', damaged: '1', rejected: '0', note: 'Accepted one unit', evidence: 'DEMO-INSPECTED-2' })) {
    await field(`${inspection} [name=${key}]`, value)
  }
  await clickText(`${inspection} button`, 'Record merchandise inspection')
  await includes('Resolution Pending')
  await labelExceptionForm('Approve inspected restock', 'restock')
  await field('[data-exception-form="restock"] [name=note]', 'Approve sealed unit only')
  await field('[data-exception-form="restock"] [name=evidence]', 'DEMO-RESTOCKED-2')
  await clickText('[data-exception-form="restock"] button', 'Approve inspected restock')
  await includes('Inspected stock restored by Administrator')
  await expect(`document.querySelector('table[aria-label="Return custody and inventory conservation"] tbody tr').lastElementChild.textContent === '0'`, 'Return custody conserves original dispatch')
  for (const width of [320, 390, 768, 1440]) {
    await viewport(width)
    await expect('document.documentElement.scrollWidth <= innerWidth', 'Delivery exception workspace fits at ' + width)
  }
  await screenshot('delivery-exception-returns-desktop-1440')
  console.log('Delivery exceptions, scoped tracking, linked support, redelivery, uncollected COD, partial receipt, inspection and restock passed')
  await changeRoute('/account/support/new')
  const orderPicker = 'form[aria-label="Support ticket form"] select:has(option[value="RES-DEMO-1"])'
  await expect(`!!document.querySelector(${JSON.stringify(orderPicker)}) && !document.querySelector('form[aria-label="Support ticket form"] option[value="RES-DEMO-2"]')`,
    'Related order picker exposes the completed owned order and excludes the other customer’s order')
  await field('form[aria-label="Support ticket form"] input[type="search"]', 'unknown')
  await includes('No matching references.')
  await field('form[aria-label="Support ticket form"] input[type="search"]', 'demo-1')
  await field(orderPicker, 'RES-DEMO-1')
  await field('#support-category', 'order')
  await field('#support-subject', 'Fictional order reference question')
  await field('#support-description', 'This fictional inquiry is about a completed pickup order.')
  await click('form[aria-label="Support ticket form"] button[type=submit]')
  await expect(`document.querySelector('.support-page .support-meta')?.textContent.includes('RES-DEMO-1')`, 'The selected owned order appears on the ticket')
  await expect('Object.keys(localStorage).length === 1 && Object.keys(JSON.parse(localStorage.getItem("kph-storefront-bag-v1"))[0]).sort().join(",") === "productId,quantity,variantId"', 'Only bag IDs and quantities are persisted')
  assert.deepEqual(errors, [], 'Browser runtime exceptions')
  assert.deepEqual(remoteRequests, [], 'Unplanned remote requests')
  console.log('Mobile menus, keyboard focus, account links, invalid products, direct admin routes and storage isolation passed')
  console.log('Screenshots saved to ' + screenshots)
} finally {
  clearTimeout(timeout)
  socket?.close()
  chrome.kill()
  chrome.stderr.destroy()
}
