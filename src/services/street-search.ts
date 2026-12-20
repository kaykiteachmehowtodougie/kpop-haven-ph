// Street suggestions from OpenStreetMap through Photon, its type-ahead search. What the customer types is sent there.
const endpoint = 'https://photon.komoot.io/api/'
const negrosOccidental = '122.3,9.4,123.6,11.05'
const houseNumber = /^\s*((?:(?:blk|block|lot|unit|#)\s*)?\d(?!\d*(?:st|nd|rd|th)\b)[\w-]*[,\s]+(?:(?:lot|unit)\s*\d[\w-]*[,\s]+)?)/i

type Place = { type?: string; name?: string; street?: string; district?: string; city?: string; county?: string }

export function splitStreet(value: string) {
  const house = houseNumber.exec(value)?.[1] ?? ''
  return { house, street: value.slice(house.length).trim() }
}

// Keeps what was typed before the street name, so choosing a suggestion does not lose the house number.
export function streetOptions(features: { properties: Place }[], city: string, house: string) {
  const plain = (value: string) => value.toLowerCase().replace(/ city$/, '')
  const town = plain(city)
  const found = features.flatMap(({ properties: place }) => {
    const street = place.type === 'street' ? place.name : place.street
    if (!street || ![place.city, place.county].some((value) => value && plain(value) === town)) return []
    return [house + [street, place.district].filter(Boolean).join(', ')]
  })
  return [...new Set(found)]
}

// True when the street, apart from any house number, is one of the suggestions.
export function isSuggested(value: string, options: string[]) {
  const key = (text: string) => splitStreet(text).street.toLowerCase()
  const typed = key(value)
  return options.some((option) => typed === key(option) || typed === key(option).split(',')[0])
}

export async function searchStreets(value: string, city: string, signal: AbortSignal) {
  const { house, street } = splitStreet(value)
  if (street.length < 3) return []
  const query = new URLSearchParams({ q: street + ', ' + city, limit: '40', bbox: negrosOccidental })
  const response = await fetch(endpoint + '?' + query, { signal, referrerPolicy: 'origin' })
  if (!response.ok) throw new Error('Street search unavailable')
  const body: { features?: { properties: Place }[] } = await response.json()
  return streetOptions(body.features ?? [], city, house)
}
