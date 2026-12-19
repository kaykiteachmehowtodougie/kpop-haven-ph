import { useEffect, useState } from 'react'
import { attachmentSize, makeMediaPreview, type AttachmentKind } from './attachments.ts'

export default function LocalMediaPreview({ file, kind }: { file: File; kind: AttachmentKind }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const preview = makeMediaPreview(file, kind)
    if (!preview) return
    setUrl(preview.url)
    return preview.dispose
  }, [file, kind])
  if (kind === 'pdf') return <p>PDF preview · {file.name} · {attachmentSize(file.size)}. The document is not opened in this preview.</p>
  if (failed) return <p role="status">Your browser could not preview this media file.</p>
  if (!url) return <p role="status">Preparing preview…</p>
  return kind === 'image'
    ? <img className="support-media" src={url} alt={'Attachment preview: ' + file.name} onError={() => setFailed(true)} />
    : <video className="support-media" src={url} aria-label={'Attachment preview: ' + file.name} controls playsInline
        preload="metadata" onError={() => setFailed(true)} />
}
