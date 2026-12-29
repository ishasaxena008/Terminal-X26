import { AnimatePresence, motion } from 'framer-motion'
import { Building2, Check, LoaderCircle, LocateFixed, Plus, Trash2, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { openTab } from '@/app/tabs'
import { api } from '@/lib/api'
import { detectDeviceAddress } from '@/lib/locate'
import type { Business } from '@/lib/types'
import { Button, cx } from '@/lib/ui'
import { reloadState } from '@/lib/ws'
import {
  addMyBusiness, clearWorkspace, DEMO_BUSINESS, isDemoBusiness,
  removeMyBusiness, sameBusiness, set, toast, useStore,
} from '@/state/store'

const field =
  'h-10 w-full rounded-lg border border-line-2 bg-panel px-3 text-[0.92rem] text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3 focus:border-accent focus:shadow-[0_0_0_3px_rgb(31_78_121/0.12)] disabled:opacity-60'

/** Modal for managing your own businesses (supports owning/switching between more than one business)
 *  with automatic competitor discovery for each business type and location. */
export function AddBusinessDialog() {
  const open = useStore((s) => s.addBusinessOpen)
  const current = useStore((s) => s.business)
  const businesses = useStore((s) => s.myBusinesses)
  const [name, setName] = useState('')
  const [website, setWebsite] = useState('')
  const [address, setAddress] = useState('')
  const [category, setCategory] = useState('')
  const [locating, setLocating] = useState(false)
  const [confirmKey, setConfirmKey] = useState<string | null>(null)
  const [deletingKey, setDeletingKey] = useState<string | null>(null)
  const [loadingDemo, setLoadingDemo] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fillMyLocation = async () => {
    setLocating(true)
    setError(null)
    try {
      const loc = await detectDeviceAddress()
      setAddress(loc.address)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLocating(false)
    }
  }

  useEffect(() => {
    if (!open) return
    setError(null)
    setConfirmKey(null)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') set({ addBusinessOpen: false }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => set({ addBusinessOpen: false })

  const runDiscoveryFor = (biz: Business) => {
    set({ setup: { running: true, steps: [], error: null }, setupOpen: false })
    api.setup({
      name: biz.name,
      website: biz.website ?? undefined,
      address: biz.address ?? undefined,
      category: biz.category,
    }).catch((err) => {
      set({ setup: { running: false, steps: [], error: (err as Error).message } })
    })
  }

  const switchTo = (biz: Business) => {
    addMyBusiness(biz)
    toast(`Switched to ${biz.name} — refreshing nearby competitors…`, 'info')
    set({ addBusinessOpen: false })
    openTab('overview')
    runDiscoveryFor(biz)
  }

  const switchToDemo = async () => {
    setLoadingDemo(true)
    setError(null)
    try {
      await api.loadDemo()
      await reloadState()
      set({ addBusinessOpen: false, setupOpen: false, answer: null, askPending: null })
      openTab('overview')
      toast(`Opened sample demo (${DEMO_BUSINESS.name})`, 'success')
    } catch (err) {
      setError(`Couldn't load demo: ${(err as Error).message}`)
    } finally {
      setLoadingDemo(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setError('Enter your business name.')
      return
    }
    const cleanUrl = website.trim()
      ? (/^https?:\/\//i.test(website.trim()) ? website.trim() : `https://${website.trim()}`)
      : null
    const nextBiz: Business = {
      name: cleanName,
      website: cleanUrl,
      address: address.trim() || null,
      lat: null,
      lng: null,
      category: category.trim().toLowerCase() || 'general',
      radius_m: 1200,
    }
    addMyBusiness(nextBiz)
    toast(`Added ${cleanName} — searching for nearby competitors…`, 'success')
    setName('')
    setWebsite('')
    setAddress('')
    setCategory('')
    set({ addBusinessOpen: false })
    openTab('overview')
    runDiscoveryFor(nextBiz)
  }

  const keyOf = (b: Business) => `${b.name}|${b.address ?? ''}`

  const handleDelete = async (biz: Business) => {
    const k = keyOf(biz)
    const wasActive = sameBusiness(biz, current)
    setDeletingKey(k)
    setError(null)
    try {
      const remaining = removeMyBusiness(biz)
      setConfirmKey(null)
      if (!wasActive) {
        toast(`Removed ${biz.name}`, 'info')
        return
      }
      if (remaining.length > 0) {
        const next = remaining[0]
        addMyBusiness(next)
        toast(`Deleted ${biz.name} — switched to ${next.name}`, 'info')
        set({ addBusinessOpen: false })
        openTab('overview')
        runDiscoveryFor(next)
      } else {
        await api.deleteBusiness()
        clearWorkspace()
        openTab('about')
        toast(`Deleted ${biz.name} — you're back to a fresh start.`, 'success')
      }
    } catch (err) {
      addMyBusiness(biz)
      setError(`Couldn't delete ${biz.name}: ${(err as Error).message}`)
    } finally {
      setDeletingKey(null)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center bg-ink/25 px-4 pt-[10vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-business-title"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10, transition: { duration: 0.15 } }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex w-full max-w-[30rem] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[var(--shadow-pop)]"
          >
            <header className="flex items-center gap-3 border-b border-line px-5 py-3.5">
              <Building2 size={17} strokeWidth={1.75} className="text-accent" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 id="add-business-title" className="text-[1rem] font-semibold text-ink">
                  Add a business
                </h2>
                <p className="text-[0.8rem] text-ink-3">
                  Manage, switch, or delete your own locations or shops.
                </p>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink"
              >
                <X size={17} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </header>

            <div className="space-y-4 px-5 py-4">
              <div>
                <p className="mb-2 text-[0.78rem] font-medium text-ink-3">Your businesses</p>
                <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel-2/40">
                  {/* Pinned sample demo — always available, never deleted */}
                  <li
                    className={cx(
                      'flex items-center gap-2 pr-3 transition-colors',
                      isDemoBusiness(current) && 'bg-accent-soft/60',
                    )}
                  >
                    <button
                      type="button"
                      disabled={loadingDemo}
                      onClick={() => {
                        setConfirmKey(null)
                        void switchToDemo()
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-ink/5 disabled:opacity-60"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[0.9rem] font-medium text-ink">{DEMO_BUSINESS.name}</span>
                          <span className="shrink-0 rounded-md bg-ink/8 px-1.5 py-0.5 text-[0.68rem] font-medium text-ink-2">
                            Demo
                          </span>
                        </div>
                        <div className="truncate text-[0.78rem] text-ink-3">
                          Sample café · always saved here
                        </div>
                      </div>
                      {loadingDemo ? (
                        <LoaderCircle size={14} className="shrink-0 animate-spin text-accent" aria-hidden="true" />
                      ) : isDemoBusiness(current) ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[0.78rem] font-medium text-accent">
                          <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                          Active
                        </span>
                      ) : (
                        <span className="shrink-0 text-[0.78rem] text-ink-3">Open</span>
                      )}
                    </button>
                  </li>

                  {businesses.map((b) => {
                      const k = keyOf(b)
                      const active = sameBusiness(b, current)
                      const confirming = confirmKey === k
                      const busy = deletingKey === k
                      return (
                        <li
                          key={k}
                          className={cx(
                            'flex items-center gap-2 pr-2 transition-colors',
                            active && 'bg-accent-soft/60',
                          )}
                        >
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setConfirmKey(null)
                              switchTo(b)
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-ink/5 disabled:opacity-60"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-[0.9rem] font-medium text-ink">{b.name}</div>
                              {(b.address || b.website) && (
                                <div className="truncate text-[0.78rem] text-ink-3">
                                  {[b.address, b.website].filter(Boolean).join(' · ')}
                                </div>
                              )}
                            </div>
                            {!confirming && (
                              active ? (
                                <span className="inline-flex shrink-0 items-center gap-1 text-[0.78rem] font-medium text-accent">
                                  <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                                  Active
                                </span>
                              ) : (
                                <span className="shrink-0 text-[0.78rem] text-ink-3">Switch</span>
                              )
                            )}
                          </button>

                          {confirming ? (
                            <div className="flex shrink-0 items-center gap-1.5 py-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDelete(b)}
                                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-danger px-2.5 text-[0.76rem] font-medium text-[#FFFDF2] transition-opacity hover:opacity-90 disabled:opacity-50"
                              >
                                {busy ? <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> : 'Delete'}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmKey(null)}
                                className="inline-flex h-7 cursor-pointer items-center rounded-md border border-line-2 bg-panel px-2 text-[0.76rem] font-medium text-ink-2 transition-colors hover:text-ink"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmKey(k)}
                              aria-label={`Delete ${b.name}`}
                              title={`Delete ${b.name}`}
                              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-danger/10 hover:text-danger"
                            >
                              <Trash2 size={15} strokeWidth={1.85} aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      )
                    })}
                </ul>
              </div>

              <form onSubmit={submit} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_1fr]">
                  <label className="block">
                    <span className="mb-1 block text-[0.82rem] font-medium text-ink">Business name</span>
                    <input
                      className={field}
                      autoFocus
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Second Street Bakery"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[0.82rem] font-medium text-ink-2">Type (optional)</span>
                    <input
                      className={field}
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="Café, bakery…"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[0.82rem] font-medium text-ink-2">Website (optional)</span>
                    <input
                      className={field}
                      type="text"
                      inputMode="url"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="yourshop.com"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 flex items-center justify-between gap-2 text-[0.82rem] font-medium text-ink-2">
                      <span>City &amp; country</span>
                      <button
                        type="button"
                        onClick={fillMyLocation}
                        disabled={locating}
                        className="inline-flex cursor-pointer items-center gap-1 text-[0.76rem] font-medium text-[#1F4E79] hover:underline disabled:opacity-50"
                      >
                        {locating ? <LoaderCircle size={11} className="animate-spin" aria-hidden="true" /> : <LocateFixed size={11} strokeWidth={2} aria-hidden="true" />}
                        {locating ? 'Locating…' : 'Use mine'}
                      </button>
                    </span>
                    <input
                      className={field}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Waterloo, ON, Canada"
                    />
                  </label>
                </div>

                {error && <p className="text-[0.86rem] text-danger">{error}</p>}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => set({ addBusinessOpen: false, addCompetitorOpen: true })}
                    className="cursor-pointer text-[0.82rem] font-medium text-accent hover:underline hover:underline-offset-4"
                  >
                    Adding a competitor instead?
                  </button>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="quiet" onClick={close}>
                      Cancel
                    </Button>
                    <Button type="submit" variant="primary" disabled={!name.trim()}>
                      <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
                      Add business
                    </Button>
                  </div>
                </div>
              </form>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
