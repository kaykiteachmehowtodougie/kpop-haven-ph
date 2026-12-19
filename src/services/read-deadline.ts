export function readDeadline(signal: AbortSignal) {
  return AbortSignal.any([signal, AbortSignal.timeout(15_000)])
}
