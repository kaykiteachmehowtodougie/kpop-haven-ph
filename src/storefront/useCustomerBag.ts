import { useEffect, useRef, useState, type SetStateAction } from 'react'
import type { BagLine } from '../features/bag/bag'
import { checkoutError, readCheckoutBag, writeCheckoutBag, type BagSnapshot } from '../services/checkout'

export function useCustomerBag(customer: boolean, guest: BagLine[], clearGuest: () => void) {
  const [snapshot, setSnapshot] = useState<BagSnapshot>()
  const [bagError, setError] = useState('')
  const [bagBusy, setBusy] = useState(customer)
  const [reload, setReload] = useState(0)
  const initialGuest = useRef(guest)
  const clear = useRef(clearGuest)
  const request = useRef(false)
  const snapshotRef = useRef<BagSnapshot | undefined>(undefined)

  useEffect(() => {
    if (!customer) return
    let active = true
    async function load() {
      try {
        let current = await readCheckoutBag()
        if (!active) return
        if (initialGuest.current.length) {
          current = await writeCheckoutBag(initialGuest.current, current.revision, true)
          if (!active) return
          initialGuest.current = []
          clear.current()
        }
        snapshotRef.current = current
        setSnapshot(current)
        setError('')
      } catch (error) {
        if (active) setError(checkoutError(error, 'Could not load your bag. Try again.'))
      } finally {
        if (active) setBusy(false)
      }
    }
    void load()
    return () => { active = false }
  }, [customer, reload])

  function setBag(update: SetStateAction<BagLine[]>, onSaved?: () => void) {
    if (request.current || !snapshotRef.current) return
    const current = snapshotRef.current
    const desired = typeof update === 'function' ? update(current.lines) : update
    if (desired === current.lines) return
    request.current = true
    setBusy(true)
    setError('')
    setSnapshot({ ...current, lines: desired })
    void writeCheckoutBag(desired, current.revision).then((fresh) => {
      snapshotRef.current = fresh
      setSnapshot(fresh)
      onSaved?.()
    }, async (error) => {
      setError(checkoutError(error, 'Could not confirm that change. Check your bag and try again.'))
      try {
        const fresh = await readCheckoutBag()
        snapshotRef.current = fresh
        setSnapshot(fresh)
      } catch {
        snapshotRef.current = undefined
        setSnapshot(undefined)
      }
    }).finally(() => {
      request.current = false
      setBusy(false)
    })
  }

  return {
    lines: snapshot?.lines ?? [], bagRevision: snapshot?.revision, bagError, bagBusy, setBag,
    reloadBag: () => { setBusy(true); setReload((value) => value + 1) },
    orderPlaced: () => {
      snapshotRef.current = undefined
      setSnapshot(undefined)
      setBusy(true)
      setReload((value) => value + 1)
    },
  }
}
