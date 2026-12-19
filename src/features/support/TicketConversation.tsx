import { useCallback, useRef, useState, type ReactNode } from 'react'
import {
  attachmentAccept, attachmentLimits, attachmentQuotaIssue, attachmentSize, inspectAttachment,
  type Attachment, type AttachmentMetadata,
} from './attachments.ts'
import { replyIssue, replyLimit, type MessageAudience } from './conversations.ts'
import { supportPreview } from './preview-service.ts'
import { SupportReadFeedback, useSupportRead } from './SupportComponents'
import { ticketDate, type SupportTicket, type TicketViewer } from './tickets.ts'
import MediaPreview from './LocalMediaPreview'

type SelectedAttachment = AttachmentMetadata & { id: string; file: File }

function SavedFilePreview({ attachment, ticketId, viewer }: { attachment: Attachment; ticketId: string; viewer: TicketViewer }) {
  const load = useCallback(() => supportPreview.readAttachment(viewer, ticketId, attachment.id), [viewer, ticketId, attachment.id])
  const { state, refresh } = useSupportRead(load)
  if (state.status !== 'ready') return <SupportReadFeedback status={state.status} retry={refresh} />
  return state.data ? <MediaPreview file={state.data} kind={attachment.kind} /> : <p role="status">This file is unavailable.</p>
}

function FileRow({ name, size, showPreview, remove }: {
  name: string; size: number; showPreview: () => ReactNode; remove?: () => void
}) {
  const [open, setOpen] = useState(false)
  return <li className="support-file">
    <span>{name} · {attachmentSize(size)}</span>
    <div className="support-actions">
      <button className="support-thread-button" type="button" aria-expanded={open} aria-label={(open ? 'Hide preview for ' : 'Preview ') + name}
        onClick={() => setOpen(value => !value)}>{open ? 'Hide preview' : 'Preview'}</button>
      {remove && <button className="support-thread-button" type="button" aria-label={'Remove ' + name} onClick={remove}>Remove</button>}
    </div>
    {open && showPreview()}
  </li>
}

function MessageComposer({ ticket, viewer, onPost }: { ticket: SupportTicket; viewer: TicketViewer; onPost: () => void }) {
  const operator = viewer.role !== 'customer'
  const guestTicket = ticket.customerId === null
  const [audience, setAudience] = useState<MessageAudience>(guestTicket ? 'internal' : 'reply')
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<SelectedAttachment[]>([])
  const [busy, setBusy] = useState(false)
  const [validating, setValidating] = useState(false)
  const [messageError, setMessageError] = useState('')
  const [fileError, setFileError] = useState('')
  const [notice, setNotice] = useState('')
  const textarea = useRef<HTMLTextAreaElement>(null)

  if (ticket.status === 'closed') return <p>This ticket is closed. Reopen it before adding a message.</p>
  const internal = audience === 'internal'
  return <form className="support-composer" aria-label="Ticket message composer" noValidate onSubmit={async event => {
    event.preventDefault()
    if (busy || validating) return
    setNotice('')
    const error = replyIssue(body)
    setMessageError(error)
    if (error) {
      textarea.current?.focus()
      return
    }
    setBusy(true)
    try {
      await supportPreview.postMessage(viewer, ticket.id, { audience, body, files: files.map(file => file.file) })
      setBody('')
      setFiles([])
      setFileError('')
      setNotice(internal ? 'Private note added.' : 'Reply added to the ticket.')
      onPost()
    } catch (error) {
      setMessageError(error instanceof Error ? error.message : 'The message could not be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }}>
    <fieldset disabled={busy} className="support-fields">
      {operator && !guestTicket && <div className="support-audience" role="group" aria-label="Message visibility">
        <label><input name="message-audience" type="radio" checked={!internal} onChange={() => setAudience('reply')} /> Customer-visible reply</label>
        <label><input name="message-audience" type="radio" checked={internal} onChange={() => setAudience('internal')} /> Private internal note</label>
      </div>}
      {internal && <p id="support-private-warning" className="support-private" role="status">
        Private note. Only authorized staff and Administrators can see this message and its attachments.
      </p>}
      <label className="support-field" htmlFor="support-message">{internal ? 'Write a private note' : 'Write a reply'}
        <textarea id="support-message" ref={textarea} rows={4} maxLength={replyLimit} value={body}
          required aria-invalid={messageError ? true : undefined}
          aria-describedby={[internal && 'support-private-warning', messageError && 'support-message-error'].filter(Boolean).join(' ') || undefined}
          onChange={event => { setBody(event.target.value); setMessageError(''); setNotice('') }} />
      </label>
      {!guestTicket && <>
        <label className="support-field" htmlFor="support-files">Attach sample files
          <input id="support-files" type="file" accept={attachmentAccept} multiple disabled={validating}
            aria-describedby={'support-file-limits' + (fileError ? ' support-file-error' : '')}
            aria-invalid={fileError ? true : undefined}
            onChange={async event => {
              const selected = Array.from(event.target.files ?? [])
              event.target.value = ''
              if (!selected.length) return
              setFileError('')
              setValidating(true)
              try {
                if (selected.length + files.length > attachmentLimits.count) throw new Error('A ticket can have up to five attachments.')
                const checked = await Promise.all(selected.map(async file => ({ ...await inspectAttachment(file), id: crypto.randomUUID(), file })))
                const next = [...files, ...checked]
                const issue = attachmentQuotaIssue(next)
                if (issue) throw new Error(issue)
                setFiles(next)
              } catch (error) {
                setFileError(error instanceof Error ? error.message : 'These files could not be checked.')
              } finally {
                setValidating(false)
              }
            }} />
        </label>
        <p id="support-file-limits">Up to five files per ticket, one video and 75 MB total. Images 5 MB, PDFs 10 MB and videos 50 MB each.</p>
        {validating && <p role="status">Checking files…</p>}
        {fileError && <p role="alert" id="support-file-error">{fileError}</p>}
        {files.length > 0 && <ul className="support-files" aria-label="Selected files">
          {files.map(file => <FileRow key={file.id} name={file.file.name} size={file.size}
            showPreview={() => <MediaPreview file={file.file} kind={file.kind} />}
            remove={validating ? undefined : () => { setFiles(current => current.filter(item => item !== file)); setFileError('') }} />)}
        </ul>}
      </>}
      {messageError && <p role="alert" id="support-message-error">{messageError}</p>}
      <div className="support-actions">
        <button className="support-thread-button" type="submit" disabled={validating || busy}>
          {busy ? 'Saving…' : internal ? 'Add private note' : 'Send reply'}
        </button>
        {notice && <span role="status">{notice}</span>}
      </div>
    </fieldset>
  </form>
}

export default function TicketConversation({ ticket, viewer, onActivity }: {
  ticket: SupportTicket; viewer: TicketViewer; onActivity?: () => void
}) {
  const load = useCallback(async () => {
    const thread = await supportPreview.readConversation(viewer, ticket.id)
    if (thread?.unread) onActivity?.()
    return thread
  }, [viewer, ticket.id, onActivity])
  const { state, refresh } = useSupportRead(load, true)
  const labels = { customer: 'Customer', staff: 'Staff', admin: 'Administrator' }

  return <section className="support-conversation" aria-labelledby="ticket-conversation-title">
    <div className="support-heading">
      <h3 id="ticket-conversation-title">Conversation</h3>
      <button className="support-thread-button" type="button" onClick={refresh}>Refresh conversation</button>
    </div>
    <p>Replies are saved to this local ticket. Times are shown in Manila.</p>
    {state.status !== 'ready' ? <SupportReadFeedback status={state.status} retry={refresh} />
      : !state.data ? <p role="status">This conversation is unavailable.</p>
        : <>
          {state.data.messages.length === 0 ? <p>No messages yet.</p>
            : <ol className="support-thread" aria-label="Ticket messages">
              {state.data.messages.map(message => <li key={message.id} className={message.audience === 'internal' ? 'support-message support-private' : 'support-message'}>
                <div className="support-heading">
                  <p><strong>{message.author.name}</strong> · {labels[message.author.role]}
                    {message.audience === 'internal' && <span className="support-note-label">Private internal note</span>}
                  </p>
                  <time dateTime={message.createdAt}>{ticketDate(message.createdAt)}</time>
                </div>
                <p className="support-description">{message.body}</p>
                {message.attachments.length > 0 && <ul className="support-files" aria-label="Message attachments">
                  {message.attachments.map(attachment => <FileRow key={attachment.id} name={attachment.name} size={attachment.size}
                    showPreview={() => <SavedFilePreview attachment={attachment} ticketId={ticket.id} viewer={viewer} />} />)}
                </ul>}
              </li>)}
            </ol>}
          <MessageComposer ticket={ticket} viewer={viewer} onPost={() => { refresh(); onActivity?.() }} />
        </>}
  </section>
}
