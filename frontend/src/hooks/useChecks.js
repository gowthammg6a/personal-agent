import {useCallback, useEffect, useRef, useState} from 'react'
import {api} from '../services/api'

export function useChecks() {
  const [state, setState] = useState({loading:true})
  const active = useRef()
  const check = useCallback(async () => {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    const timer = setTimeout(() => controller.abort('timeout'), 12000)
    setState(old => ({...old, loading:true}))
    try {
      const data = await api('setup', {signal:controller.signal})
      if (!controller.signal.aborted) setState({...data, online:true, checked:new Date()})
    } catch (error) {
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') {
        const hosted = location.hostname.endsWith('.vercel.app')
        const issue = controller.signal.reason === 'timeout' ? 'Timeout'
          : error?.status ? 'HTTP ' + error.status
          : error instanceof SyntaxError ? 'Invalid response' : 'Connection failed'
        setState({online:false, ready:false, hosted, issue, checked:new Date()})
      }
    } finally { clearTimeout(timer) }
  }, [])
  useEffect(() => { check(); return () => active.current?.abort() }, [check])
  return [state, check]
}
