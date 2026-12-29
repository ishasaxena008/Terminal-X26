import { AnimatePresence, motion } from 'framer-motion'
import { LoaderCircle, Plus, Store, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { reloadState } from '@/lib/ws'
import { Button } from '@/lib/ui'
import { set, toast, useStore } from '@/state/store'

const field =
  'h-10 w-full rounded-lg border border-line-2 bg-panel px-3 text-[0.92rem] text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3 focus:border-accent focus:shadow-[0_0_0_3px_rgb(31_78_121/0.12)] disabled:opacity-60'

function parseQuickPrices(raw: string): { product: string; price: number }[] {
  const out: { product: string; price: number }[] = []
  const chunks = raw.split(/[,\n;]+/)
  for (const ch of chunks) {
    const m = ch.trim().match(/^([A-Za-z][A-Za-z\s'-]{1,28}?)\s*(?:is|at|=|:)?\s*\$?\s*(\d{1,3}(?:\.\d{1,2})?)$/i)
    if (!m) continue
    const price = parseFloat(m[2])
    if (price > 0 && price < 500) {
      out.push({ product: m[1].trim(), price })
    }
  }
  return out
}

/** Modal to manually track any specific competitor—even one outside automatic discovery or in a different field. */
export function AddCompetitorDialog() {
  const open = useStore((s) => s.addCompetitorOpen)
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [url, setUrl] = useState('')
  const [dist, setDist] = useState('')
  const [pricesText, setPricesText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') set({ addCompetitorOpen: false }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => {
    if (busy) return
    set({ addCompetitorOpen: false })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) {
      setError('Enter the competitor name.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const parsedPrices = parseQuickPrices(pricesText)
      const parsedDist = dist.trim() ? Number(dist.trim()) : null
      const cleanUrl = url.trim()
        ? (/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`)
        : undefined
      await api.addCompetitor({
        name: cleanName,
        url: cleanUrl,
        distance_m: parsedDist != null && Number.isFinite(parsedDist) ? parsedDist : null,
        prices: parsedPrices.length ? parsedPrices : undefined,
        fill_sample: parsedPrices.length === 0,
      })
      await reloadState()
      const suffix = category.trim() ? ` (${category.trim()})` : ''
      toast(`Added competitor ${cleanName}${suffix} to your table, threats, and chart`, 'success')
      setName('')
      setCategory('')
      setUrl('')
      setDist('')
      setPricesText('')
      set({ addCompetitorOpen: false })
    } catch (err) {
      setError((err as Error).message || 'Could not add that competitor.')
    } finally {
      setBusy(false)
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
            aria-labelledby="add-competitor-title"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10, transition: { duration: 0.15 } }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex w-full max-w-[30rem] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-[var(--shadow-pop)]"
          >
            <header className="flex items-center gap-3 border-b border-line px-5 py-3.5">
              <Store size={17} strokeWidth={1.75} className="text-accent" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 id="add-competitor-title" className="text-[1rem] font-semibold text-ink">
                  Add a competitor manually
                </h2>
                <p className="text-[0.8rem] text-ink-3">
                  Track any specific business—even outside your field or auto-discovery.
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

            <form onSubmit={submit} className="space-y-3.5 px-5 py-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_1fr]">
                <label className="block">
                  <span className="mb-1 block text-[0.82rem] font-medium text-ink">Competitor name</span>
                  <input
                    className={field}
                    autoFocus
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Pilot Coffee"
                    disabled={busy}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[0.82rem] font-medium text-ink-2">Field / type (optional)</span>
                  <input
                    className={field}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Bakery, grocery…"
                    disabled={busy}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.5fr_1fr]">
                <label className="block">
                  <span className="mb-1 block text-[0.82rem] font-medium text-ink-2">Website (optional)</span>
                  <input
                    className={field}
                    type="text"
                    inputMode="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="pilotcoffee.com/menu"
                    disabled={busy}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[0.82rem] font-medium text-ink-2">Distance in m (optional)</span>
                  <input
                    className={field}
                    inputMode="numeric"
                    value={dist}
                    onChange={(e) => setDist(e.target.value)}
                    placeholder="450"
                    disabled={busy}
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-[0.82rem] font-medium text-ink-2">
                  Known prices (optional)
                </span>
                <textarea
                  rows={2}
                  value={pricesText}
                  onChange={(e) => setPricesText(e.target.value)}
                  placeholder="Latte $5.10, Cappuccino $4.65, Cold Brew $5.25"
                  disabled={busy}
                  className="w-full resize-none rounded-lg border border-line-2 bg-panel px-3 py-2 text-[0.9rem] text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3 focus:border-accent focus:shadow-[0_0_0_3px_rgb(31_78_121/0.12)] disabled:opacity-60"
                />
                <span className="mt-1 block text-[0.76rem] leading-relaxed text-ink-3">
                  Leave prices blank to fill in starting estimates so they appear on the table and chart right away.
                </span>
              </label>

              {error && <p className="text-[0.86rem] text-danger">{error}</p>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button type="button" variant="quiet" onClick={close} disabled={busy}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
                  {busy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <Plus size={15} strokeWidth={2.2} aria-hidden="true" />}
                  {busy ? 'Adding…' : 'Add competitor'}
                </Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
