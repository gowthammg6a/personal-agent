export async function api(path, {token, data, signal, text = false} = {}) {
  const headers = {}
  if (token) headers.Authorization = 'Bearer ' + token
  if (data) headers['Content-Type'] = 'application/json'
  const response = await fetch('/api/' + path, {
    headers, method: data ? 'PATCH' : 'GET', body: data ? JSON.stringify(data) : undefined,
    signal: signal || AbortSignal.timeout(12000), cache: 'no-store',
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    const error = new Error(payload?.detail || 'API request failed (HTTP ' + response.status + ').')
    error.status = response.status
    throw error
  }
  return text ? response.text() : response.json()
}
