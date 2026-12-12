const placementPath = '/rest/v1/rpc/submit_checkout'

export function checkoutPlacementTraffic(project) {
  const current = new Map()
  const requests = []

  return {
    requests,
    record({ method, params }) {
      if (method === 'Network.requestWillBeSent') {
        const { request, requestId, redirectResponse } = params
        const previous = current.get(requestId)
        if (redirectResponse && previous) {
          previous.status = redirectResponse.status
          previous.redirected = true
          current.delete(requestId)
        }
        const url = new URL(request.url)
        if (url.origin !== project || url.pathname !== placementPath) return
        const entry = { requestId, method: request.method, status: null, failed: false, redirected: false }
        current.set(requestId, entry)
        requests.push(entry)
      } else if (method === 'Network.responseReceived') {
        const entry = current.get(params.requestId)
        if (entry) entry.status = params.response.status
      } else if (method === 'Network.loadingFailed') {
        const entry = current.get(params.requestId)
        if (entry) entry.failed = true
      }
    },
    posts() {
      return requests.filter((request) => request.method === 'POST')
    },
  }
}
