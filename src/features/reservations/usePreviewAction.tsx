import { useState } from 'react'

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The preview action failed.'
}

export function usePreviewAction() {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(action: () => string | void | Promise<string | void>) {
    setError('')
    setMessage('')
    setBusy(true)
    try { setMessage(await action() ?? '') }
    catch (cause) { setError(errorMessage(cause)) }
    finally { setBusy(false) }
  }
  return { run, busy, feedback: <><p role="status">{message}</p>{error && <p role="alert">{error}</p>}</> }
}
