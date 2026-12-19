import type { Attachment } from './attachments.ts'
import type { TicketViewer } from './tickets.ts'

export const replyLimit = 1000
export type MessageAudience = 'reply' | 'internal'

export type SupportMessage = {
  id: string
  audience: MessageAudience
  author: { name: string; role: TicketViewer['role'] }
  body: string
  createdAt: string
  attachments: Attachment[]
}

export type ConversationActivity = { latestActivity: string; unread: number }
export type SupportConversation = ConversationActivity & { messages: SupportMessage[] }
export type MessageDraft = { audience: MessageAudience; body: string; files: readonly File[] }

export const previewAuthors = {
  customer: { name: 'Demo Customer', role: 'customer' },
  staff: { name: 'Demo Staff', role: 'staff' },
  admin: { name: 'Demo Admin', role: 'admin' },
} as const

export function replyIssue(body: string) {
  if (!body.trim()) return 'Enter a message before sending.'
  if (body.trim().length > replyLimit) return `Keep the message to ${replyLimit} characters or fewer.`
  return ''
}
