import { ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type TouchEvent } from 'react'
import type { CatalogImage } from '../../features/catalog/products'

export default function ProductGallery({ images, name, badge }: {
  images: readonly [CatalogImage, ...CatalogImage[]]; name: string; badge?: string
}) {
  const [selectedId, setSelected] = useState(images[0].id)
  const [enlarged, setEnlarged] = useState(false)
  const imageDescription = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const ignoreTapUntil = useRef(0)
  const touch = useRef<{ x: number; y: number } | undefined>(undefined)
  const current = Math.max(0, images.findIndex((image) => image.id === selectedId))
  const image = images[current]
  const caption = `Image ${current + 1} of ${images.length}${image.alt ? `. ${image.alt}` : ''}`
  const multiple = images.length > 1

  useEffect(() => {
    if (!enlarged) return
    const modal = dialog.current
    modal?.showModal()
    return () => modal?.close()
  }, [enlarged])

  function move(direction: number) {
    if (multiple) setSelected(images[(current + direction + images.length) % images.length].id)
  }

  function closeGallery() {
    dialog.current?.close()
    setEnlarged(false)
    trigger.current?.focus()
  }

  function startSwipe(event: TouchEvent) {
    const contact = event.touches[0]
    touch.current = event.touches.length === 1 && contact ? { x: contact.clientX, y: contact.clientY } : undefined
  }

  function endSwipe(event: TouchEvent) {
    const start = touch.current
    const contact = event.changedTouches[0]
    touch.current = undefined
    if (!start || !contact) return
    const dx = contact.clientX - start.x
    const dy = contact.clientY - start.y
    if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) {
      ignoreTapUntil.current = Date.now() + 300
      move(dx < 0 ? 1 : -1)
    }
  }

  function arrows() {
    return multiple && <>
      <button className="gallery-previous" type="button" aria-label="Previous image" onClick={() => move(-1)}><ChevronLeft size={20} /></button>
      <button className="gallery-next" type="button" aria-label="Next image" onClick={() => move(1)}><ChevronRight size={20} /></button>
    </>
  }

  return <div className="gallery product-gallery">
    <div className="thumbs" role="group" aria-label="Product images">
      {images.map((item, index) => <button key={item.id} type="button" className={item.id === image.id ? 'active' : ''}
        aria-pressed={item.id === image.id} aria-label={'Show image ' + (index + 1) + (item.alt ? ' — ' + item.alt : '')}
        onClick={() => setSelected(item.id)}><img src={item.url} alt="" loading="lazy" /></button>)}
    </div>
    <div className="main-image" onTouchStart={startSwipe} onTouchEnd={endSwipe} onTouchCancel={() => { touch.current = undefined }}>
      <button ref={trigger} className="gallery-enlarge" type="button" aria-label="Enlarge product image" aria-describedby={imageDescription} onClick={(event) => {
        if (event.detail === 0 || Date.now() >= ignoreTapUntil.current) setEnlarged(true)
      }}>
        <img src={image.url} alt={image.alt || name} />
        <span><Maximize2 size={17} aria-hidden="true" /></span>
      </button>
      <span id={imageDescription} className="visually-hidden" role="status">{caption}</span>
      {arrows()}
      {badge && <span className="badge">{badge}</span>}
    </div>
    {enlarged && <dialog ref={dialog} className="gallery-lightbox" aria-label={name + ' enlarged images'}
      onCancel={(event) => { event.preventDefault(); closeGallery() }} onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          move(event.key === 'ArrowLeft' ? -1 : 1)
        }
      }}>
      <button className="gallery-close" type="button" aria-label="Close enlarged image" autoFocus onClick={closeGallery}><X size={22} aria-hidden="true" /></button>
      <div className="gallery-lightbox-image" onTouchStart={startSwipe} onTouchEnd={endSwipe} onTouchCancel={() => { touch.current = undefined }}>
        <img src={image.url} alt={image.alt || name} />
        {arrows()}
      </div>
      <p role="status">{caption}</p>
    </dialog>}
  </div>
}
