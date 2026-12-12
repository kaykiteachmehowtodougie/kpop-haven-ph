import { useCallback, useId, useState } from 'react'
import { catalogImageError, catalogImagePlaceholder, newCatalogImagePath } from '../../services/catalog-media'
import { Dialog } from '../components/Workspace'
import type { AdminGalleryImage } from '../model'

export type GalleryDraft = AdminGalleryImage & { file?: File }

function ImagePreview({ image }: { image: GalleryDraft }) {
  const preview = useCallback((node: HTMLImageElement | null) => {
    if (!node || !image.file) return
    const source = URL.createObjectURL(image.file)
    node.src = source
    return () => URL.revokeObjectURL(source)
  }, [image.file])
  return <img ref={preview} src={image.url ?? catalogImagePlaceholder} alt={image.alt || 'Image preview'} />
}

export default function GalleryEditor({ title, productId, variantId = null, images, busy, update }: {
  title: string; productId: string; variantId?: string | null; images: GalleryDraft[]; busy: boolean
  update: (images: GalleryDraft[]) => void
}) {
  const [error, setError] = useState('')
  const [previewId, setPreviewId] = useState<string>()
  const group = useId()
  const preview = images.find((item) => item.id === previewId)

  function choose(files: FileList | null, replacing?: GalleryDraft) {
    if (!files?.length) return
    const available: GalleryDraft[] = []
    const errors: string[] = []
    for (const file of Array.from(files)) {
      const invalid = catalogImageError(file)
      if (invalid) errors.push(file.name + ' — ' + invalid)
      else available.push({
        id: replacing?.id ?? crypto.randomUUID(), variant_id: variantId,
        asset_path: 'storage:' + newCatalogImagePath(productId, file), alt: replacing?.alt || file.name.replace(/\.[^.]+$/, ''),
        file, sort_order: 0,
      })
    }
    if (available.length) update(replacing
      ? images.map((image) => image.id === replacing.id ? available[0] : image)
      : [...images, ...available])
    setError(errors.join(' '))
  }

  function move(index: number, to: number) {
    const next = [...images]
    const [selected] = next.splice(index, 1)
    next.splice(to, 0, selected)
    update(next)
  }

  return <section className="catalog-gallery-editor" aria-labelledby={group}>
    <h4 id={group}>{title}</h4>
    <label className="catalog-file-picker">
      <span>Add images</span>
      <input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => {
        choose(event.currentTarget.files)
        event.currentTarget.value = ''
      }} />
    </label>
    <small>JPEG, PNG or WebP up to 5 MB per image</small>
    {error && <p className="form-error" role="alert">{error}</p>}
    {images.length > 0 && <ol className="catalog-gallery-list">
      {images.map((image, index) => <li key={image.id}>
        <button className="catalog-image-preview" type="button" aria-label={'Preview image ' + (index + 1)}
          disabled={busy} onClick={() => setPreviewId(image.id)}><ImagePreview image={image} /></button>
        <div>
          {index === 0 && <small className="catalog-cover-label">Cover</small>}
          <label>Image description
            <input required disabled={busy} value={image.alt} onChange={(event) =>
              update(images.map((entry) => entry.id === image.id ? { ...entry, alt: event.target.value } : entry))} />
          </label>
          <div className="table-actions">
            {index > 0 && <button className="row-action" type="button" disabled={busy} onClick={() => move(index, 0)}>Make cover</button>}
            <button className="row-action" type="button" disabled={busy || index === 0} onClick={() => move(index, index - 1)}>Move earlier</button>
            <button className="row-action" type="button" disabled={busy || index === images.length - 1} onClick={() => move(index, index + 1)}>Move later</button>
            <label className="catalog-replace-image">Replace image
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => {
                choose(event.currentTarget.files, image)
                event.currentTarget.value = ''
              }} />
            </label>
            <button className="danger-action" type="button" disabled={busy}
              onClick={() => update(images.filter((entry) => entry.id !== image.id))}>Remove image</button>
          </div>
        </div>
      </li>)}
    </ol>}
    {preview && <Dialog title={preview.alt || 'Image preview'} close={() => setPreviewId(undefined)}>
      <div className="catalog-image-full"><ImagePreview image={preview} /></div>
      <button className="row-action" type="button" onClick={() => setPreviewId(undefined)}>Close preview</button>
    </Dialog>}
  </section>
}
