// Notify readers only after an acknowledged write. Never broadcast catalog data.
const channelName = 'kph:catalog-changed'

export function announceCatalogChange() {
  try {
    const channel = new BroadcastChannel(channelName)
    channel.postMessage('refresh')
    channel.close()
  } catch { /* Browsers without channels still refresh on focus and on the timer. */ }
}

export function watchCatalogChanges(refresh: () => void) {
  try {
    const channel = new BroadcastChannel(channelName)
    channel.onmessage = event => { if (event.data === 'refresh') refresh() }
    return () => channel.close()
  } catch { return () => {} }
}
