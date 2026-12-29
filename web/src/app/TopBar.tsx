import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Plus } from 'lucide-react'
import { useState } from 'react'
import { cx } from '@/lib/ui'
import { WatchdogMark } from '@/lib/ui/WatchdogMark'
import { goHome, set, useStore } from '@/state/store'
import { openTab, type Tab, useTab } from './tabs'

const ABOUT_SECTIONS = [
  { id: 'mission', label: 'Mission' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'faq', label: 'FAQ' },
  { id: 'team', label: 'The team' },
]

const NAV_TABS: { id: Tab; label: string }[] = [
  { id: 'about', label: 'About' },
  { id: 'overview', label: 'Overview' },
  { id: 'competitors', label: 'Competitors' },
  { id: 'research', label: 'Research' },
]

/** Single persistent navigation bar shared identically across every page of Watchdog. */
export function TopBar() {
  const tab = useTab((s) => s.tab)
  const setupOpen = useStore((s) => s.setupOpen)
  const researchCount = useStore((s) => s.research.length)
  const [aboutMenuOpen, setAboutMenuOpen] = useState(false)

  const handleNavClick = (id: Tab) => {
    setAboutMenuOpen(false)
    if (id === 'about') {
      set({ setupOpen: false })
      openTab('about')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    if (id === 'overview') {
      goHome()
    } else {
      set({ setupOpen: false })
    }
    openTab(id)
  }

  const jumpToAboutSection = (sectionId: string) => {
    setAboutMenuOpen(false)
    set({ setupOpen: false })
    const alreadyAbout = tab === 'about' && !setupOpen
    openTab('about')
    const scrollNow = () => {
      const el = document.getElementById(sectionId)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    if (alreadyAbout) scrollNow()
    else window.setTimeout(scrollNow, 60)
  }

  return (
    <header className="sticky top-0 z-30 h-14 shrink-0 border-b border-line bg-bg/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
        {/* Zone 1: Consistent brand mark */}
        <button
          type="button"
          onClick={() => handleNavClick('about')}
          className="flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg py-1 text-ink transition-opacity duration-150 hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <WatchdogMark size={24} />
          <span className="font-[family-name:var(--font-display)] text-[1.3rem] font-extrabold leading-none tracking-[-0.03em] text-[#1F4E79]">
            Watchdog
          </span>
        </button>

        {/* Zone 2: Simple, identical navigation options; About reveals section links on hover */}
        <nav
          aria-label="Primary navigation"
          className="flex h-full items-stretch gap-1 sm:gap-3"
        >
          {NAV_TABS.map((item) => {
            const active = !setupOpen && tab === item.id
            if (item.id === 'about') {
              return (
                <div
                  key={item.id}
                  className="relative flex h-full items-stretch"
                  onMouseEnter={() => setAboutMenuOpen(true)}
                  onMouseLeave={() => setAboutMenuOpen(false)}
                  onFocus={() => setAboutMenuOpen(true)}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setAboutMenuOpen(false)
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleNavClick('about')}
                    aria-current={active ? 'page' : undefined}
                    aria-haspopup="menu"
                    aria-expanded={aboutMenuOpen}
                    className={cx(
                      'flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap border-b-2 px-2.5 text-[0.9rem] transition-colors duration-150 sm:px-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                      active
                        ? 'border-[#1F4E79] font-semibold text-[#1F4E79]'
                        : 'border-transparent text-ink-2 hover:text-ink',
                    )}
                  >
                    <span>About</span>
                    <ChevronDown
                      size={13}
                      strokeWidth={2}
                      aria-hidden="true"
                      className={cx('transition-transform duration-150', aboutMenuOpen && 'rotate-180')}
                    />
                  </button>

                  <AnimatePresence>
                    {aboutMenuOpen && (
                      <motion.div
                        role="menu"
                        aria-label="About sections"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 2 }}
                        transition={{ duration: 0.14, ease: 'easeOut' }}
                        className="absolute left-0 top-full z-40 mt-0 min-w-[11rem] overflow-hidden rounded-b-xl border border-t-0 border-line bg-panel py-1.5 shadow-[var(--shadow-pop)]"
                      >
                        {ABOUT_SECTIONS.map((sec) => (
                          <button
                            key={sec.id}
                            type="button"
                            role="menuitem"
                            onClick={() => jumpToAboutSection(sec.id)}
                            className="flex w-full cursor-pointer items-center px-4 py-2 text-left text-[0.86rem] text-ink-2 transition-colors duration-150 hover:bg-panel-2 hover:text-[#1F4E79] focus-visible:bg-panel-2 focus-visible:text-[#1F4E79] focus-visible:outline-none"
                          >
                            {sec.label}
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )
            }

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 text-[0.9rem] transition-colors duration-150 sm:px-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                  active
                    ? 'border-[#1F4E79] font-semibold text-[#1F4E79]'
                    : 'border-transparent text-ink-2 hover:text-ink',
                )}
              >
                {item.label}
                {item.id === 'research' && researchCount > 0 && (
                  <span className="tnum font-mono text-[0.75rem] text-ink-3">({researchCount})</span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Zone 3: Single consistent primary action */}
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={() => set({ addBusinessOpen: true })}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1F4E79] px-3.5 text-[0.86rem] font-medium text-[#FFFDF2] transition-[background-color,transform] duration-150 hover:bg-[#173D60] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98]"
          >
            <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            <span className="hidden sm:inline">Add business</span>
            <span className="sm:hidden">Add</span>
          </button>
        </div>
      </div>
    </header>
  )
}
