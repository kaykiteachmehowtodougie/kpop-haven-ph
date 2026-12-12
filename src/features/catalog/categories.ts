import { Disc3, Gem, Lightbulb, Shirt, Timer } from 'lucide-react'

export const categories = [
  { name: 'Albums', key: 'albums', icon: Disc3 },
  { name: 'Lightsticks', key: 'lightsticks', icon: Lightbulb },
  { name: 'Collectibles', key: 'collectibles', icon: Gem },
  { name: 'Apparel', key: 'apparel', icon: Shirt },
  { name: 'Pre-orders', key: 'pre-orders', icon: Timer },
] as const

export type CategoryName = (typeof categories)[number]['name']
