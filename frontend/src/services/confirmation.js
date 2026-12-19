// Never render provider error descriptions from the address bar.
export function readCallback(href) {
  const url = new URL(href)
  const fragment = new URLSearchParams(url.hash.slice(1))
  const param = key => url.searchParams.get(key) || fragment.get(key)
  return {
    present: Boolean(param('code') || param('error') || param('error_code') ||
      param('error_description') || param('access_token')),
    code: param('error_code') || param('error') || ''
  }
}

export function confirmationError(code) {
  if (code === 'otp_expired' || code === 'otp_disabled') {
    return 'This link has expired or was already used. Try signing in first. If your email is still unconfirmed, request a fresh link.'
  }
  if (code === 'access_denied') {
    return 'The confirmation link was rejected. Try signing in first, then request a new link if needed.'
  }
  return 'Automatic sign-in did not finish. Try your email and password. If still unconfirmed, request a new link and open it in this browser.'
}

export function isEmailLimit(error) {
  return error.code === 'over_email_send_rate_limit' || /email rate limit/i.test(error.message || '')
}

export function authMessage(error) {
  if (error.code === 'email_not_confirmed' || /email not confirmed/i.test(error.message || '')) {
    return 'Email not confirmed. Open the latest signup email for this project, or request a new link below. You do not need to register again.'
  }
  if (isEmailLimit(error)) {
    return 'Supabase reached its email limit. Check your inbox and spam. If you need a new link, wait about an hour before retrying.'
  }
  if (error.status === 429 || error.code === 'over_request_rate_limit') {
    return 'Too many requests. Wait before trying again.'
  }
  if (error.code === 'email_address_not_authorized') {
    return 'This project cannot send to that address. Check the project team email or configure your own SMTP provider.'
  }
  return error.message || 'Could not reach the authentication service. Try again.'
}
