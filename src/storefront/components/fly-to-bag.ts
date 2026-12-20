/** Sends a copy of the product picture into the header bag, then bumps the bag. */
export function flyToBag(from: HTMLImageElement | null) {
  const bag = document.querySelector('.cart-button')
  if (!from || !bag || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const start = from.getBoundingClientRect()
  const end = bag.getBoundingClientRect()
  const copy = from.cloneNode() as HTMLImageElement
  copy.alt = ''
  copy.className = 'fly-to-bag'
  Object.assign(copy.style, { left: start.left + 'px', top: start.top + 'px', width: start.width + 'px', height: start.height + 'px' })
  document.body.append(copy)
  const x = end.left + end.width / 2 - (start.left + start.width / 2)
  const y = end.top + end.height / 2 - (start.top + start.height / 2)
  copy.animate([
    { transform: 'none', opacity: 1 },
    { transform: `translate(${x}px, ${y}px) scale(.08)`, opacity: .6 },
  ], { duration: 700, easing: 'cubic-bezier(.5, -.2, .7, 1)' }).finished.finally(() => {
    copy.remove()
    bag.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' })
  })
}
