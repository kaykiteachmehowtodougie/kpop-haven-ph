import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { useAdmin } from '../context'
import { anonymousAuditActor, commitAudit, type AuditAction } from './events'

export function useAuditEntry(action: AuditAction, ok: boolean, enabled = true) {
  const { preview } = useAdmin()
  const { pathname } = useLocation()
  const actor = preview?.actor
  const offline = Boolean(preview)
  const previous = useRef('')
  useEffect(() => {
    if (!offline || !enabled) return
    const signature = [pathname, action, ok, actor?.id, actor?.role, actor?.branch].join('/')
    if (previous.current === signature) return
    previous.current = signature
    commitAudit({ key: crypto.randomUUID(), actor: actor ? { id: actor.id, role: actor.role, branch: actor.branch } : anonymousAuditActor,
      at: Date.now(), action, ok, reason: ok ? undefined : 'scope' })
  }, [action, actor, enabled, offline, ok, pathname])
}
