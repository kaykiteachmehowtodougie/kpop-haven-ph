// Call only from an approved staging harness with the application's initialized client.
// Never serialize client, session, result rows or error details.
export async function integrationHealth({ client, configuration, approvedOrigin, scopeProbe }) {
  const report = {
    configuration: 'missing', endpoint: 'untested', authentication: 'untested',
    catalog: 'untested', inventory: 'untested', orders: 'untested', tenant: 'unverified',
  }
  if (!client || configuration?.mode !== 'connected' || !configuration.url ||
      configuration.environment !== 'staging' || configuration.url !== approvedOrigin ||
      client.supabaseUrl !== approvedOrigin || !configuration.key?.startsWith('sb_publishable_')) return report
  report.configuration = 'present'
  try {
    const response = await fetch(new URL('/auth/v1/health', approvedOrigin), {
      headers: { apikey: configuration.key }, redirect: 'error', signal: AbortSignal.timeout(8000),
    })
    report.endpoint = response.ok ? 'reachable' : 'http-error'
  } catch {
    report.endpoint = 'unreachable'
    return report
  }
  async function check(name, run) {
    try { report[name] = await run() ? 'passed' : 'failed' }
    catch { report[name] = 'failed' }
  }
  await check('authentication', async () => {
    const { data, error } = await client.auth.getUser()
    return !error && Boolean(data?.user?.id)
  })
  async function query(name, rpc, args) {
    await check(name, async () => {
      const { data, error } = await client.rpc(rpc, args).abortSignal(AbortSignal.timeout(8000))
      return !error && data !== null && data !== undefined
    })
  }
  await query('catalog', 'read_storefront_catalog', {})
  if (report.authentication !== 'passed') return report
  await query('inventory', 'read_inventory_report_stock', {})
  await query('orders', 'read_order_list', { p_workspace: true, p_limit: 1 })
  if (scopeProbe) await check('tenant', async () => {
    const proof = await scopeProbe(client)
    return ['authorizedStoreRead','foreignStoreDenied','foreignBranchDenied','foreignCustomerDenied']
      .every(key => proof?.[key] === true)
  })
  return report
}
