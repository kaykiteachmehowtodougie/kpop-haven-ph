const MB = 1_000_000

export const attachmentLimits = { image: 5 * MB, pdf: 10 * MB, video: 50 * MB, combined: 75 * MB, count: 5, videos: 1 }
export const attachmentAccept = '.jpg,.jpeg,.png,.webp,.pdf,.mp4,.mov'
export type AttachmentKind = 'image' | 'pdf' | 'video'
export type AttachmentMetadata = { kind: AttachmentKind; size: number }
export type Attachment = AttachmentMetadata & { id: string; name: string }

const formats = {
  jpg: { kind: 'image', type: 'image/jpeg', signature: 'jpeg' },
  jpeg: { kind: 'image', type: 'image/jpeg', signature: 'jpeg' },
  png: { kind: 'image', type: 'image/png', signature: 'png' },
  webp: { kind: 'image', type: 'image/webp', signature: 'webp' },
  pdf: { kind: 'pdf', type: 'application/pdf', signature: 'pdf' },
  mp4: { kind: 'video', type: 'video/mp4', signature: 'mp4' },
  mov: { kind: 'video', type: 'video/quicktime', signature: 'mov' },
} as const
type Signature = typeof formats[keyof typeof formats]['signature']

function matchesHeader(bytes: Uint8Array, signature: Signature) {
  const text = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end))
  switch (signature) {
    case 'jpeg': return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    case 'png': return [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
    case 'webp': return text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP'
    case 'pdf': return text(0, 5) === '%PDF-'
    case 'mp4': return text(4, 8) === 'ftyp' && /^(?:isom|iso[2-9]|mp4[12]|avc1|dash|M4V )$/.test(text(8, 12))
    case 'mov': return text(4, 12) === 'ftypqt  '
  }
}

export async function inspectAttachment(file: File): Promise<AttachmentMetadata> {
  const extension = file.name.split('.').at(-1)?.toLowerCase() ?? ''
  if (!Object.hasOwn(formats, extension)) throw new Error(`${file.name}: choose a JPG, PNG, WEBP, PDF, MP4 or MOV file.`)
  const format = formats[extension as keyof typeof formats]
  if (file.type && file.type !== format.type) throw new Error(`${file.name}: the file type does not match its extension.`)
  if (file.size === 0) throw new Error(`${file.name}: the file is empty.`)
  const maximum = attachmentLimits[format.kind]
  if (file.size > maximum) throw new Error(`${file.name}: the maximum is ${maximum / MB} MB for this file type.`)
  if (!matchesHeader(new Uint8Array(await file.slice(0, 12).arrayBuffer()), format.signature)) {
    throw new Error(`${file.name}: the file contents do not match a supported format.`)
  }
  return { kind: format.kind, size: file.size }
}

export function attachmentQuotaIssue(attachments: readonly AttachmentMetadata[]) {
  if (attachments.length > attachmentLimits.count) return 'A ticket can have up to five attachments.'
  if (attachments.filter(file => file.kind === 'video').length > attachmentLimits.videos) return 'A ticket can have only one video.'
  if (attachments.reduce((sum, file) => sum + file.size, 0) > attachmentLimits.combined) {
    return 'Attachments on a ticket can total up to 75 MB.'
  }
  return ''
}

export function attachmentSize(size: number) {
  return size >= MB ? `${(size / MB).toFixed(1)} MB` : `${Math.max(1, Math.ceil(size / 1000))} KB`
}

export function makeMediaPreview(file: File, kind: AttachmentKind, api = URL) {
  if (kind === 'pdf') return null
  const url = api.createObjectURL(file)
  return { url, dispose: () => api.revokeObjectURL(url) }
}
