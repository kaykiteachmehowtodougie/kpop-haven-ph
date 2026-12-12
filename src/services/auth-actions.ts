import { passwordIssue, validEmail } from './auth-rules'
import { authCallbackUrl, registrationRequiresConfirmation, supabase } from './supabase'

const requested = 'If the address is eligible, check your inbox for the link.'
const emailError = 'We could not request the email. Try again later.'

export async function requestAuthEmail(email: string, resend: boolean) {
  const client = supabase
  const redirectTo = authCallbackUrl()
  if (!client || !redirectTo) return 'Email verification and recovery are unavailable on this site.'
  if (!validEmail(email)) return 'Enter a valid email address.'

  try {
    const { error } = resend
      ? await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: redirectTo } })
      : await client.auth.resetPasswordForEmail(email, { redirectTo })
    return error && !['user_not_found', 'user_already_exists', 'email_exists'].includes(error.code ?? '')
      ? emailError : requested
  } catch {
    return emailError
  }
}

export async function registerCustomer({ name, email, phone, password, confirmation }: {
  name: string; email: string; phone: string; password: string; confirmation: string
}) {
  const client = supabase
  const redirectTo = authCallbackUrl()
  if (!client || !redirectTo) return 'Registration is unavailable on this site.'
  if (!name || name.length > 100 || !validEmail(email) || phone.replace(/\D/g, '').length < 10 || phone.length > 30) {
    return 'Enter your name, a valid email address, and a valid mobile number.'
  }
  const issue = passwordIssue(password, confirmation)
  if (issue) return issue

  try {
    if (!await registrationRequiresConfirmation()) {
      return 'Registration is unavailable until verified email signup is enabled.'
    }
    const { data, error } = await client.auth.signUp({
      email, password,
      options: { emailRedirectTo: redirectTo, data: { display_name: name, phone } },
    })
    if (data.session) {
      await client.auth.signOut({ scope: 'local' })
      return 'Registration requires email confirmation. Contact support if this continues.'
    }
    if (error && !['user_already_exists', 'email_exists'].includes(error.code ?? '')) return emailError
    return 'If the address is eligible, check your inbox to verify your email before signing in.'
  } catch {
    return emailError
  }
}

export async function signInWithPassword(email: string, password: string) {
  if (!supabase) return 'Sign-in is unavailable on this site.'
  if (!validEmail(email) || !password) return 'Enter a valid email address and password.'
  try {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error?.code === 'email_not_confirmed') return 'Verify your email before signing in. You can resend the verification link.'
    if (error) return 'Unable to sign in. Check your email and password and try again.'
    return ''
  } catch {
    return 'Sign-in is temporarily unavailable.'
  }
}
