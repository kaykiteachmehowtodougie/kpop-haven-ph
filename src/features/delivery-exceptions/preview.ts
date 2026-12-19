import { reservationPreview } from '../reservations/service.ts'
import { paymentAdmin } from '../payment-preview/service.ts'
import { createDeliveryExceptions } from './service.ts'
import { auditedPreview, type AuditAction } from '../../admin/security-audit/events.ts'

const auditKinds: Record<string, AuditAction> = { inspect: 'Return inspection', restock: 'Return restocking', 'approve-financial': 'Refund approval' }
export const deliveryExceptions = auditedPreview(createDeliveryExceptions({
  now: reservationPreview.clock,
  sources: () => reservationPreview.deliveryHandoffs(paymentAdmin), subscribeSource: reservationPreview.subscribe,
  restock: (viewer, source, reference, lines) => reservationPreview.restoreDelivery(viewer, source.order, reference, lines),
}), { act: args => {
  const command = args[2]
  return command && typeof command === 'object' && 'kind' in command && Object.hasOwn(auditKinds, String(command.kind))
    ? auditKinds[String(command.kind)] : undefined
} })
