import { motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check, LoaderCircle, LocateFixed, MapPin, Square, X } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { detectDeviceAddress } from '@/lib/locate'
import type { SetupStep } from '@/lib/types'
import { cx } from '@/lib/ui'
import { set, toast, useStore } from '@/state/store'

const stagger = (i: number) => ({
  initial: { opacity: 0, y: 12, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  transition: { duration: 0.3, ease: 'easeOut' as const, delay: i * 0.1 },
})

function Step({ s }: { s: SetupStep }) {
  return (
    <li className="flex gap-3">
      <span
        className={cx(
          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
          s.status === 'done' && 'bg-green-soft text-green',
          s.status === 'failed' && 'bg-danger-soft text-danger',
          s.status === 'running' && 'text-accent',
        )}
      >
        {s.status === 'running' ? <LoaderCircle size={16} strokeWidth={2} className="animate-spin" aria-hidden />
          : s.status === 'done' ? <Check size={12} strokeWidth={2.75} aria-hidden />
            : <X size={12} strokeWidth={2.75} aria-hidden />}
      </span>
      <span className={cx('text-[0.95rem] leading-snug', s.status === 'running' ? 'text-ink' : 'text-ink-2')}>{s.text}</span>
    </li>
  )
}

/** Progress of the setup run; also shown on the dashboard while prices are still being read. */
export function SetupProgress({ compact = false }: { compact?: boolean }) {
  const setup = useStore((s) => s.setup)
  if (!setup.steps.length && !setup.running) return null
  return (
    <div className={cx(compact && 'rounded-xl border border-transparent bg-panel p-3.5 shadow-[var(--shadow-card)]')}>
      {compact && <p className="mb-2 text-[0.8rem] font-medium text-ink-3">Setting up</p>}
      <ol className="space-y-2.5" aria-live="polite">
        {setup.steps.map((s) => <Step key={s.key} s={s} />)}
        {setup.running && !setup.steps.length && <Step s={{ key: 'start', status: 'running', text: 'Starting…' }} />}
      </ol>
    </div>
  )
}

/** First run / Change business: the owner gives their website (or name + address); Watchdog finds who's around them. */
export function Setup() {
  const setup = useStore((s) => s.setup)
  const online = useStore((s) => s.backendOnline)
  const mode = useStore((s) => s.mode)
  const biz = useStore((s) => s.business)
  const editing = useStore((s) => s.setupOpen)
  // start from what was used last time, so going back means editing, not retyping
  const prev = setup.input ?? (biz ? { website: biz.website, name: biz.name, address: biz.address } : undefined)
  const [website, setWebsite] = useState(prev?.website ?? '')
  const [manual, setManual] = useState(!!(prev?.address && !prev?.website))
  const [name, setName] = useState(prev?.website ? '' : prev?.name ?? '')
  const [address, setAddress] = useState(prev?.website ? '' : prev?.address ?? '')
  const [locating, setLocating] = useState(false)
  const busy = setup.running
  const canRun = online || mode === 'mock'
  const started = useRef(false)

  const fillMyLocation = async () => {
    setLocating(true)
    try {
      const loc = await detectDeviceAddress()
      setManual(true)
      setAddress(loc.address)
      toast(`Using your location: ${loc.address}`, 'success')
    } catch (err) {
      toast((err as Error).message, 'error')
    } finally {
      setLocating(false)
    }
  }

  // a new setup finished: back to the dashboard
  useEffect(() => {
    if (busy) { started.current = true; return }
    if (started.current && editing && !setup.error) set({ setupOpen: false })
  }, [busy, editing, setup.error])

  const stop = () => api.setupCancel().catch((e) => toast(`Couldn't stop: ${e.message}`, 'error'))

  const start = (e: FormEvent) => {
    e.preventDefault()
    const body = { website: website.trim() || undefined, name: name.trim() || undefined, address: address.trim() || undefined }
    if (!body.website && !(body.name && body.address) && !body.address) {
      toast('Enter your website, or your business name and address.', 'error')
      return
    }
    set({ setup: { running: true, steps: [], error: null } })
    api.setup(body).catch((err) => {
      set({ setup: { running: false, steps: [], error: err.message } })
    })
  }

  const field = 'h-11 w-full rounded-lg border border-line-2 bg-panel px-3.5 text-[0.98rem] text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3 focus:border-accent focus:shadow-[0_0_0_3px_rgb(31_78_121/0.12)] disabled:opacity-60'

  return (
    <div className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto px-6 py-[8vh]">
      <div className="w-full max-w-[36rem]">
        {biz && editing && !busy && (
          <button
            onClick={() => set({ setupOpen: false })}
            className="-ml-2 mb-6 flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[0.9rem] text-ink-2 transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
          >
            <ArrowLeft size={16} strokeWidth={1.75} aria-hidden /> Back to {biz.name}
          </button>
        )}
        <motion.h1 {...stagger(0)} className="font-[family-name:var(--font-display)] text-[2rem] font-bold leading-tight tracking-[-0.025em] text-ink">
          {editing ? 'Set up your business' : 'See who you’re up against.'}
        </motion.h1>
        <motion.p {...stagger(1)} className="mt-2 text-[1rem] leading-relaxed text-ink-2">
          Enter your website—or your business name and street address. Watchdog looks up nearby businesses like yours via OpenStreetMap and lines them up on one grid.
        </motion.p>

        <motion.form {...stagger(2)} onSubmit={start} className="mt-7 space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-[0.85rem] font-medium text-ink">Your website</span>
            <input
              className={field}
              type="text"
              inputMode="url"
              autoFocus
              placeholder="yourcafe.com"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              disabled={busy}
            />
          </label>

          {manual ? (
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1.4fr]">
                <label className="block">
                  <span className="mb-1.5 block text-[0.85rem] font-medium text-ink">Business name</span>
                  <input className={field} placeholder="Corner Café" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[0.85rem] font-medium text-ink">Street address / city &amp; country</span>
                  <input className={field} placeholder="123 King St N, Waterloo, Canada" value={address} onChange={(e) => setAddress(e.target.value)} disabled={busy} />
                </label>
              </div>
              <button
                type="button"
                onClick={fillMyLocation}
                disabled={busy || locating}
                className="inline-flex cursor-pointer items-center gap-1.5 text-[0.84rem] font-medium text-[#1F4E79] hover:underline hover:underline-offset-4 disabled:opacity-50"
              >
                {locating ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <LocateFixed size={14} strokeWidth={1.85} aria-hidden="true" />}
                {locating ? 'Detecting your location…' : 'Use my device location'}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4">
              <button type="button" onClick={() => setManual(true)} className="flex cursor-pointer items-center gap-1.5 text-[0.88rem] text-ink-2 hover:text-ink">
                <MapPin size={14} strokeWidth={1.75} aria-hidden /> No website, or it doesn’t show your address? Add it
              </button>
              <button
                type="button"
                onClick={fillMyLocation}
                disabled={busy || locating}
                className="inline-flex cursor-pointer items-center gap-1.5 text-[0.86rem] font-medium text-[#1F4E79] hover:underline hover:underline-offset-4 disabled:opacity-50"
              >
                {locating ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <LocateFixed size={14} strokeWidth={1.85} aria-hidden="true" />}
                {locating ? 'Detecting…' : 'Use my location'}
              </button>
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={busy || !canRun}
              className="flex h-11 cursor-pointer items-center gap-2 rounded-lg bg-[#1F4E79] px-5 text-[0.95rem] font-medium text-[#FFFDF2] transition-[background-color,transform] duration-150 ease-out hover:bg-[#173D60] disabled:cursor-not-allowed disabled:opacity-50 motion-safe:enabled:active:scale-[0.97]"
            >
              {busy ? <LoaderCircle size={17} strokeWidth={2} className="animate-spin" aria-hidden /> : null}
              {busy ? 'Looking around…' : 'Find my competitors'}
              {!busy && <ArrowRight size={17} strokeWidth={2} aria-hidden />}
            </button>
            {busy && (
              <button
                type="button"
                onClick={stop}
                className="flex h-11 cursor-pointer items-center gap-2 rounded-lg px-4 text-[0.92rem] text-ink-2 transition-[background-color,color] duration-150 hover:bg-ink/5 hover:text-ink"
              >
                <Square size={13} strokeWidth={2.25} aria-hidden /> Stop and edit
              </button>
            )}
            {!busy && biz && (
              <button
                type="button"
                onClick={() => set({ setupOpen: false })}
                className="h-11 cursor-pointer rounded-lg px-3 text-[0.9rem] font-medium text-ink-2 hover:bg-ink/5 hover:text-ink"
              >
                Keep current data
              </button>
            )}
          </div>
        </motion.form>

        {(setup.steps.length > 0 || setup.running || setup.error) && (
          <motion.div {...stagger(0)} className="mt-8 border-t border-line pt-6">
            <SetupProgress />
            {setup.error && <p className="mt-4 text-[0.95rem] leading-relaxed text-danger">{setup.error}</p>}
          </motion.div>
        )}

        <motion.p {...stagger(3)} className="mt-10 text-[0.82rem] leading-relaxed text-ink-3">
          Nearby businesses are found via OpenStreetMap (Nominatim, Photon, and Overpass). In this browser preview, competitor prices start with editable estimates—connect the Python backend with a Gemini key for automated website scraping and email drafts.
        </motion.p>
      </div>
    </div>
  )
}
