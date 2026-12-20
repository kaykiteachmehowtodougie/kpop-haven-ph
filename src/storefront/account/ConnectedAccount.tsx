import { pageCache } from '../../services/page-cache'
import Skeleton from '../../admin/components/Skeleton'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../services/supabase'
import type { Json } from '../../services/database.types'
import type { CustomerProfile, SavedAddress } from '../StorefrontContext'
import AddressBook from './AddressBook'
import ProfileEditor from './ProfileEditor'
import Button from '../components/Button'

function addressFields(value: Json) {
  const fields = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return (key: string) => typeof fields[key] === 'string' ? fields[key] : ''
}

export function ConnectedProfile({ customerId }: { customerId: string }) {
  const [profile, setProfile] = useState<CustomerProfile | undefined>(() => pageCache.get('profile:' + customerId) as CustomerProfile | undefined)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const cancel = new AbortController()
    async function load() {
      const result = await supabase!.from('customers').select('display_name,email,phone,favorite_artist')
        .eq('id', customerId).abortSignal(cancel.signal).single()
      if (cancel.signal.aborted) return
      if (result.error || !result.data) { setFailed(true); return }
      const data = result.data
      const next = { fullName: data.display_name, email: data.email ?? '', phone: data.phone ?? '', favoriteArtist: data.favorite_artist }
      pageCache.set('profile:' + customerId, next)
      setProfile(next)
    }
    void load().catch(() => { if (!cancel.signal.aborted) setFailed(true) })
    return () => cancel.abort()
  }, [customerId, attempt])

  if (failed) return <p role="alert">Your profile could not be loaded.{' '}
    <Button variant="ghost" onClick={() => { setFailed(false); setAttempt((value) => value + 1) }}>Retry profile</Button></p>
  if (!profile) return <Skeleton label="Loading profile…" />

  return <ProfileEditor connected profile={profile} onSave={async (next) => {
    const { error } = await supabase!.rpc('update_customer_profile', {
      p_name: next.fullName, p_phone: next.phone, p_favorite_artist: next.favoriteArtist,
    })
    if (error) throw error
    pageCache.set('profile:' + customerId, next)
    setProfile(next)
  }} />
}

export async function readAddresses(customerId: string, signal?: AbortSignal): Promise<SavedAddress[]> {
  const query = supabase!.from('customer_addresses').select('id,label,address,is_default')
    .eq('customer_id', customerId).order('is_default', { ascending: false }).order('id')
  const { data, error } = signal ? await query.abortSignal(signal) : await query
  if (error || !data) throw error ?? new Error('Addresses unavailable')

  return data.map((row) => {
    const field = addressFields(row.address)
    return {
      id: row.id, label: row.label, isDefault: row.is_default,
      recipient: field('recipient'), phone: field('phone'), street: field('street'),
      city: field('city') || field('locality'), province: field('province'), postalCode: field('postalCode'),
    }
  })
}

export async function saveAddress({ id, label, isDefault, ...fields }: SavedAddress, existing: boolean) {
  const { data, error } = await supabase!.rpc('save_customer_address', {
    p_address: existing ? id : null, p_label: label, p_fields: fields,
  })
  if (error || !data) throw error ?? new Error('Address unavailable')
  return { ...fields, id: data, label, isDefault }
}

export function ConnectedAddresses({ customerId }: { customerId: string }) {
  const [addresses, setAddresses] = useState(() => pageCache.get('addresses:' + customerId) as SavedAddress[] | undefined)
  const [failed, setFailed] = useState(false)
  const [stale, setStale] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const refreshVersion = useRef(0)

  useEffect(() => {
    const cancel = new AbortController()
    void readAddresses(customerId, cancel.signal).then((rows) => {
      if (!cancel.signal.aborted) setAddresses(rows)
    }, () => { if (!cancel.signal.aborted) setFailed(true) })
    return () => cancel.abort()
  }, [customerId, attempt])

  useEffect(() => { if (addresses) pageCache.set('addresses:' + customerId, addresses) }, [addresses, customerId])

  async function refresh() {
    // A successful mutation stays successful if the subsequent read is interrupted.
    const version = ++refreshVersion.current
    setRefreshing(true)
    try {
      const rows = await readAddresses(customerId)
      if (version === refreshVersion.current) { setAddresses(rows); setStale(false) }
    } catch { if (version === refreshVersion.current) setStale(true) }
    finally { if (version === refreshVersion.current) setRefreshing(false) }
  }

  if (failed) return <p role="alert">Your addresses could not be loaded.{' '}
    <Button variant="ghost" onClick={() => { setFailed(false); setAttempt((value) => value + 1) }}>Retry addresses</Button></p>
  if (!addresses) return <Skeleton label="Loading saved addresses…" />

  return <>
    {stale && <p role="status">Your change was saved. The latest addresses could not be loaded.{' '}
      <Button variant="ghost" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? 'Refreshing…' : 'Refresh addresses'}</Button></p>}
    <AddressBook addresses={addresses}
      onSave={async (address) => {
        const existing = addresses.some((entry) => entry.id === address.id)
        const saved = await saveAddress(address, existing)
        const next = { ...saved, isDefault: saved.isDefault ?? addresses.length === 0 }
        setAddresses(existing ? addresses.map((entry) => entry.id === address.id ? next : entry) : [...addresses, next])
        await refresh()
      }}
      onRemove={async (id) => {
        const { error } = await supabase!.rpc('remove_customer_address', { p_address: id })
        if (error) throw error
        const removed = addresses.find((address) => address.id === id)
        const remaining = addresses.filter((address) => address.id !== id)
        const firstId = remaining.map((address) => address.id).sort()[0]
        setAddresses(removed?.isDefault ? remaining.map((address) => ({ ...address, isDefault: address.id === firstId })) : remaining)
        await refresh()
      }}
      onSetDefault={async (id) => {
        const { error } = await supabase!.rpc('set_default_customer_address', { p_address: id })
        if (error) throw error
        setAddresses(addresses.map((address) => ({ ...address, isDefault: address.id === id })))
        await refresh()
      }} />
  </>
}
