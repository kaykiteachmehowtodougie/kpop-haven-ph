import assert from 'node:assert/strict'
import test from 'node:test'
import { checkoutPlacementTraffic } from './checkout-placement-traffic.mjs'

const project = 'https://fixture.example.invalid'
const endpoint = project + '/rest/v1/rpc/submit_checkout'
const request = (requestId, method, url = endpoint, redirectResponse) => ({
  method: 'Network.requestWillBeSent', params: { requestId, request: { method, url }, redirectResponse },
})
const response = (requestId, status, url = endpoint) => ({
  method: 'Network.responseReceived', params: { requestId, response: { status, url } },
})

test('counts the actual placement once and ignores successful preflight and unrelated requests', () => {
  const events = [
    request('preflight', 'OPTIONS'), response('preflight', 204),
    request('order', 'POST'), response('order', 200), response('order', 200),
    request('read', 'GET'), response('read', 200),
    request('other-rpc', 'POST', project + '/rest/v1/rpc/review_checkout'),
    request('other-path', 'POST', project + '/unrelated/submit_checkout'),
    request('other-origin', 'POST', 'https://other.example.invalid/rest/v1/rpc/submit_checkout'),
  ]
  const traffic = checkoutPlacementTraffic(project)
  events.forEach(traffic.record)
  assert.deepEqual(traffic.requests.map((entry) => entry.method), ['OPTIONS', 'POST', 'GET'])
  assert.deepEqual(traffic.posts().map(({ requestId, status }) => [requestId, status]), [['order', 200]])
})

test('keeps retries, failures and redirects visible as distinct placement attempts', () => {
  const traffic = checkoutPlacementTraffic(project)
  const events = [
    request('failed', 'POST'), { method: 'Network.loadingFailed', params: { requestId: 'failed' } },
    request('retry', 'POST'), response('retry', 200),
    request('redirect', 'POST'), request('redirect', 'GET', project + '/other', { status: 302 }),
    response('redirect', 200, project + '/other'),
  ]
  events.forEach(traffic.record)
  assert.deepEqual(traffic.posts().map(({ requestId, status, failed, redirected }) =>
    [requestId, status, failed, redirected]), [
    ['failed', null, true, false], ['retry', 200, false, false], ['redirect', 302, false, true],
  ])
})
