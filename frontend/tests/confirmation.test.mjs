import test from 'node:test'
import assert from 'node:assert/strict'
import {readCallback,confirmationError,authMessage} from '../src/services/confirmation.js'

test('reads query and fragment callbacks without returning authorization credentials',()=>{
  assert.deepEqual(readCallback('http://127.0.0.1:8000/?code=secret'),{present:true,code:''})
  assert.deepEqual(readCallback('http://127.0.0.1:8000/'),{present:false,code:''})
  assert.deepEqual(readCallback('http://127.0.0.1:8000/#error=access_denied&error_code=otp_expired'),{present:true,code:'otp_expired'})
})
test('callback diagnostics use trusted text',()=>{
  assert.match(confirmationError('otp_expired'),/expired/)
  assert.doesNotMatch(confirmationError('untrusted'),/untrusted/)
})
test('existing accounts get a confirmation prompt without re-registering',()=>{
  assert.match(authMessage({code:'email_not_confirmed'}),/do not need to register/)
  assert.match(authMessage({message:'Email not confirmed'}),/new link/)
})
test('provider and generic throttling have separate recovery text',()=>{
  assert.match(authMessage({code:'over_email_send_rate_limit',status:429}),/hour/)
  assert.match(authMessage({status:429}),/Too many requests/)
})
