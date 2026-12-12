export function shopPath(category: string) {
  return `/shop?${new URLSearchParams({ category })}`
}
