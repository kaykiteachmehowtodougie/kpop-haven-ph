// Explicit offline hosting builds select this replacement.
export const appMode = 'demo'
export const internalDemoBuild = false
export const configuredEnvironment = undefined
export const supabase = null

export async function initializeBackend() {}
export function authCallbackUrl() { return null }
export async function registrationRequiresConfirmation() { return false }
