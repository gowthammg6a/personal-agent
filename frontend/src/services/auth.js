import {createClient} from '@supabase/supabase-js'
import {api} from './api'

let client
export async function connect() {
  const {url, key} = await api('config')
  if (!client) {
    client = createClient(url, key, {
      auth: {persistSession:true, autoRefreshToken:true, detectSessionInUrl:true, flowType:'pkce'}
    })
  }
  return client
}
