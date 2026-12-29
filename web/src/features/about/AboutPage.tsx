import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { openTab } from '@/app/tabs'
import { WatchdogMark } from '@/lib/ui/WatchdogMark'
import { goHome, set, useStore } from '@/state/store'

const PILLARS = [
  {
    num: '01.',
    title: 'Watches nearby menus for you',
    body: 'Track local competitors on one quiet grid. Watchdog checks public menu pages and flags price cuts, new items, fee additions, and cup-size changes as they happen.',
  },
  {
    num: '02.',
    title: 'Explains the why behind the move',
    body: 'A lower price rarely happens in isolation. Watchdog pairs each change with local openings, hiring news, and recent pricing history so you see context instead of raw spreadsheets.',
  },
  {
    num: '03.',
    title: 'Never acts on its own—just ask the assistant',
    body: 'Watchdog never alters anything or acts from your side on its own, ever. Whenever you want advice on how to respond to or beat your competitors—or any pricing question—just ask the assistant chatbot directly, and it will do whatever it can within its capacity when you ask it to.',
  },
]

const WORKFLOW = [
  { step: '1', label: 'Add your shop', detail: 'Enter your website or address so Watchdog finds businesses near you.' },
  { step: '2', label: 'Track neighbors', detail: 'Add any competitor by name or link to see prices side by side.' },
  { step: '3', label: 'Catch the shift', detail: 'Spots a latte drop or hidden oat-milk fee before regulars notice.' },
  { step: '4', label: 'Choose a response', detail: 'Review plain-English options and approve only what fits your margin.' },
]

const FAQS = [
  {
    q: 'Does Watchdog change my prices or message competitors automatically?',
    a: 'No. Suggestions stay paused until you explicitly approve them. Even price-request email drafts are only sent after you review the wording and press Send.',
  },
  {
    q: 'Where do competitor prices come from?',
    a: 'From publicly listed menu pages and neighborhood business listings via OpenStreetMap. If a price is not published anywhere, Watchdog leaves it blank or lets you enter it yourself.',
  },
  {
    q: 'How do I add my own business or a specific competitor?',
    a: 'Use Set up my business on this page to look up your location automatically, click Add business in the top bar to add or switch between multiple businesses you own, or click + Add competitor on Overview or Competitors to track any specific business manually—even outside your field.',
  },
  {
    q: 'Can I talk to the assistant instead of typing?',
    a: 'Yes. The Assistant box on the Overview page includes a microphone button so you can ask questions, update your prices, or add a competitor hands-free.',
  },
  {
    q: 'Is the dashboard using live data right now?',
    a: 'In this preview environment, Watchdog opens with built-in sample cafés so you can explore the grid, timeline, threat breakdown, and assistant immediately. Use My business or connect the Python backend to track live websites.',
  },
]

const TEAM_ROLES = [
  { label: 'Core Platform & API', note: 'Backend architecture, live events & database' },
  { label: 'Scraping & Change Detection', note: 'Menu reading, size checks & diff engine' },
  { label: 'Pricing & Threat Analysis', note: 'Threat scores, context & action drafts' },
  { label: 'Voice Integration', note: 'Hands-free commands & quick lookups' },
  { label: 'Dashboard Interface', note: 'Price grid, alerts, point-and-ask UI' },
  { label: 'Listening & Research', note: 'Opt-in mention lookup & price history' },
]

/** Interactive editorial SVG preview that links straight into the live Overview dashboard. */
function PriceWatchGraphic({ onOpen }: { onOpen: () => void }) {
  const competitors = useStore((s) => s.competitors)
  const ourLatte = useStore((s) => s.our_menu.find((m) => m.product === 'Latte')?.price ?? 4.75)

  return (
    <figure className="w-full" aria-label="Sample price comparison diagram showing a competitor dropping a latte price below your baseline">
      <div className="rounded-xl border border-[#E7E0C4] bg-[#FFFEF9] p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#EFE9D2] pb-3">
          <span className="text-[0.9rem] font-semibold text-[#152A32]">Latte price watch</span>
          <span className="font-[family-name:var(--font-mono)] text-[0.75rem] text-[#687470] tabular-nums">
            {competitors.length || 4} tracked · Last 14 days
          </span>
        </div>

        <svg viewBox="0 0 520 190" className="mt-4 w-full overflow-visible" role="img" aria-label="Line diagram comparing your latte price against two competitors">
          {[32, 82, 132].map((y, i) => (
            <g key={y}>
              <line x1="42" x2="504" y1={y} y2={y} stroke="#EFE9D2" strokeWidth="1" />
              <text
                x="34"
                y={y + 4}
                textAnchor="end"
                fill="#687470"
                fontSize="11"
                fontFamily="IBM Plex Mono, monospace"
              >
                {['$5.25', `$${ourLatte.toFixed(2)}`, '$4.00'][i]}
              </text>
            </g>
          ))}

          <path d="M42,58 H290 V50 H504" fill="none" stroke="#A5B4B0" strokeWidth="1.75" strokeLinejoin="round" />
          <circle cx="504" cy="50" r="3" fill="#A5B4B0" />

          <path d="M42,82 H504" fill="none" stroke="#152A32" strokeWidth="2" strokeDasharray="5 4" />
          <circle cx="504" cy="82" r="3.2" fill="#152A32" />

          <path d="M42,82 H324 V136 H504" fill="none" stroke="#1F4E79" strokeWidth="2.5" strokeLinejoin="round" />
          <line x1="324" x2="324" y1="22" y2="150" stroke="#D9CFA6" strokeWidth="1" strokeDasharray="2 3" />
          <circle cx="324" cy="136" r="4.5" fill="#7FE5B6" stroke="#152A32" strokeWidth="1.6" />
          <circle cx="504" cy="136" r="3.2" fill="#1F4E79" />

          <text x="334" y="34" fill="#152A32" fontSize="11" fontFamily="IBM Plex Sans, sans-serif" fontWeight="500">
            Cut flagged · $3.95 (−17%)
          </text>

          <text x="42" y="172" fill="#687470" fontSize="11" fontFamily="IBM Plex Sans, sans-serif">14d ago</text>
          <text x="324" y="172" textAnchor="middle" fill="#687470" fontSize="11" fontFamily="IBM Plex Sans, sans-serif">Tue</text>
          <text x="504" y="172" textAnchor="end" fill="#687470" fontSize="11" fontFamily="IBM Plex Sans, sans-serif">Today</text>
        </svg>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFE9D2] pt-3 text-[0.78rem] text-[#44514E]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-2">
              <span className="h-[2px] w-4 border-t-2 border-dashed border-[#152A32]" aria-hidden="true" />
              You <span className="font-[family-name:var(--font-mono)] text-[#687470] tabular-nums">${ourLatte.toFixed(2)}</span>
            </span>
            <span className="flex items-center gap-2">
              <span className="h-[2px] w-4 bg-[#1F4E79]" aria-hidden="true" />
              Daily Grind <span className="font-[family-name:var(--font-mono)] text-[#687470] tabular-nums">$3.95</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onOpen}
            className="inline-flex cursor-pointer items-center gap-1 font-medium text-[#1F4E79] hover:underline hover:underline-offset-4"
          >
            View live table
            <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </figure>
  )
}

function RadarMark() {
  return (
    <svg width="88" height="88" viewBox="0 0 88 88" fill="none" aria-hidden="true" className="shrink-0">
      <circle cx="44" cy="44" r="40" stroke="#E5DCBC" strokeWidth="1" />
      <circle cx="44" cy="44" r="27" stroke="#DCD1AB" strokeWidth="1" strokeDasharray="3 3" />
      <circle cx="44" cy="44" r="13" stroke="#152A32" strokeWidth="1.25" />
      <line x1="44" y1="4" x2="44" y2="84" stroke="#EDE6CB" strokeWidth="1" />
      <line x1="4" y1="44" x2="84" y2="44" stroke="#EDE6CB" strokeWidth="1" />
      <line x1="44" y1="44" x2="66" y2="25" stroke="#1F4E79" strokeWidth="1.5" />
      <circle cx="44" cy="44" r="3.5" fill="#152A32" />
      <circle cx="66" cy="25" r="4" fill="#7FE5B6" stroke="#152A32" strokeWidth="1.25" />
      <circle cx="26" cy="30" r="2.75" fill="#1F4E79" />
      <circle cx="58" cy="64" r="2.75" fill="#A5B4B0" />
    </svg>
  )
}

export function AboutPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0)

  const goToDashboard = () => {
    goHome()
    openTab('overview')
    window.scrollTo({ top: 0 })
  }

  const goToSetup = () => {
    set({ setupOpen: true })
    openTab('overview')
    window.scrollTo({ top: 0 })
  }

  return (
    <div className="flex flex-1 flex-col bg-[#FFFDF2] text-[#152A32]">
      <main id="top">
        {/* Hero: big Watchdog display wordmark + interactive chart preview */}
        <section className="mx-auto max-w-[1160px] px-6 pb-20 pt-14 sm:px-8 sm:pb-24 sm:pt-20">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-16">
            <div>
              <div className="flex items-center gap-3.5">
                <WatchdogMark size={40} />
                <span className="text-[0.86rem] font-medium text-[#687470]">
                  Real-time competitor tracking
                </span>
              </div>

              <h1 className="mt-5 font-[family-name:var(--font-display)] text-[clamp(3.75rem,9vw,7.25rem)] font-extrabold leading-[0.92] tracking-[-0.045em] text-[#152A32] [text-wrap:balance]">
                Watchdog
              </h1>

              <p className="mt-6 max-w-[44ch] text-[1.12rem] leading-[1.6] text-[#44514E] sm:text-[1.22rem]">
                Keep an eye on every competitor near your business in real time. Spot price cuts, menu shifts, and new openings the day they happen—without checking ten websites every morning.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={goToSetup}
                  className="inline-flex h-12 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-lg bg-[#1F4E79] px-6 text-[0.96rem] font-medium text-[#FFFDF2] transition-[background-color,transform] duration-150 hover:bg-[#173D60] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4E79] active:scale-[0.98]"
                >
                  Set up my business
                  <ArrowRight size={17} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>

            <PriceWatchGraphic onOpen={goToDashboard} />
          </div>
        </section>

        {/* Mission / Purpose */}
        <section id="mission" className="scroll-mt-14 border-y border-[#EAE3C8] bg-[#FCF6DC]">
          <div className="mx-auto max-w-[1160px] px-6 py-20 sm:px-8 sm:py-24">
            <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16">
              <div>
                <RadarMark />
                <h2 className="mt-6 font-[family-name:var(--font-display)] text-[clamp(2rem,4vw,2.75rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[#152A32] [text-wrap:balance]">
                  Built so local owners stop finding out last.
                </h2>
                <p className="mt-5 max-w-[46ch] text-[1.02rem] leading-[1.68] text-[#44514E]">
                  Independent cafés, bakeries, and neighborhood shops don&apos;t have a pricing team watching the street every day. Our aim with Watchdog is straightforward: turn scattered public menu pages and local news into one calm screen you can read in thirty seconds before opening.
                </p>
              </div>

              <div className="divide-y divide-[#E3DAB8] border-y border-[#E3DAB8]">
                {PILLARS.map((p) => (
                  <div key={p.num} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 py-7 sm:grid-cols-[3rem_minmax(0,1fr)]">
                    <span className="font-[family-name:var(--font-mono)] text-[0.9rem] font-medium text-[#1F4E79] tabular-nums">
                      {p.num}
                    </span>
                    <div>
                      <h3 className="text-[1.12rem] font-semibold tracking-[-0.01em] text-[#152A32]">
                        {p.title}
                      </h3>
                      <p className="mt-2 max-w-[54ch] text-[0.97rem] leading-[1.65] text-[#44514E]">
                        {p.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-14 mx-auto max-w-[1160px] px-6 py-20 sm:px-8 sm:py-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-[54ch]">
              <h2 className="font-[family-name:var(--font-display)] text-[clamp(2rem,3.6vw,2.5rem)] font-bold leading-[1.1] tracking-[-0.03em] text-[#152A32] [text-wrap:balance]">
                How it works day to day
              </h2>
              <p className="mt-3 text-[1.02rem] leading-[1.65] text-[#44514E]">
                Four small steps from entering your prices to responding when a competitor moves.
              </p>
            </div>
            <button
              type="button"
              onClick={goToSetup}
              className="inline-flex cursor-pointer items-center gap-1.5 text-[0.92rem] font-medium text-[#1F4E79] hover:underline hover:underline-offset-4"
            >
              Try with your website
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-x-10 gap-y-10 border-t border-[#EAE3C8] pt-10 sm:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW.map((item) => (
              <div key={item.step} className="flex flex-col">
                <span className="font-[family-name:var(--font-mono)] text-[0.82rem] font-medium text-[#1F4E79] tabular-nums">
                  Step {item.step}
                </span>
                <h3 className="mt-2.5 text-[1.06rem] font-semibold text-[#152A32]">
                  {item.label}
                </h3>
                <p className="mt-2 text-[0.94rem] leading-[1.6] text-[#44514E]">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-14 border-t border-[#EAE3C8] bg-[#FFFEF7]">
          <div className="mx-auto max-w-[1160px] px-6 py-20 sm:px-8 sm:py-24">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.65fr)_minmax(0,1.35fr)] lg:gap-16">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-[clamp(2rem,3.6vw,2.5rem)] font-bold leading-[1.1] tracking-[-0.03em] text-[#152A32]">
                  Common questions
                </h2>
                <p className="mt-3 max-w-[34ch] text-[0.98rem] leading-[1.65] text-[#44514E]">
                  Plain answers on what Watchdog checks, what stays private, and how it behaves.
                </p>
              </div>

              <div className="divide-y divide-[#EAE3C8] border-y border-[#EAE3C8]">
                {FAQS.map((item, idx) => {
                  const isOpen = openFaq === idx
                  return (
                    <div key={item.q}>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                        className="flex w-full cursor-pointer items-center justify-between gap-6 py-5 text-left text-[1.02rem] font-medium text-[#152A32] transition-colors duration-150 hover:text-[#1F4E79] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4E79]"
                      >
                        <span>{item.q}</span>
                        <span className="shrink-0 text-[#687470]" aria-hidden="true">
                          {isOpen ? <Minus size={18} strokeWidth={1.75} /> : <Plus size={18} strokeWidth={1.75} />}
                        </span>
                      </button>
                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <motion.div
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ duration: 0.16, ease: 'easeOut' }}
                            className="pb-5 pr-8 text-[0.96rem] leading-[1.68] text-[#44514E]"
                          >
                            {item.a}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Team */}
        <section id="team" className="scroll-mt-14 border-t border-[#EAE3C8] bg-[#FCF6DC]">
          <div className="mx-auto max-w-[1160px] px-6 py-20 sm:px-8 sm:py-24">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-16">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-[clamp(2rem,3.6vw,2.5rem)] font-bold leading-[1.1] tracking-[-0.03em] text-[#152A32]">
                  The team
                </h2>
                <p className="mt-3 max-w-[38ch] text-[0.98rem] leading-[1.65] text-[#44514E]">
                  Created by a team of undergrad students from <strong className="font-semibold text-[#152A32]">University of Waterloo</strong> at the Terminal X 26 hackathon across six focused tracks.
                </p>
              </div>

              <ul className="grid grid-cols-1 gap-x-10 gap-y-5 border-t border-[#E3DAB8] pt-6 sm:grid-cols-2 lg:border-t-0 lg:pt-0">
                {TEAM_ROLES.map((member) => (
                  <li key={member.label} className="border-b border-[#E3DAB8] pb-4">
                    <div className="text-[1rem] font-semibold text-[#152A32]">{member.label}</div>
                    <div className="mt-0.5 text-[0.88rem] text-[#55615D]">{member.note}</div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

      </main>

      <footer className="border-t border-[#EAE3C8] bg-[#FFFDF2]">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-4 px-6 py-7 text-[0.85rem] text-[#687470] sm:px-8">
          <span className="flex items-center gap-2 font-[family-name:var(--font-display)] font-bold text-[#152A32]">
            <WatchdogMark size={18} />
            Watchdog
          </span>
          <div className="flex flex-wrap items-center gap-6">
            <button type="button" onClick={goToDashboard} className="cursor-pointer transition-colors hover:text-[#152A32]">Overview</button>
            <button type="button" onClick={() => { openTab('competitors'); window.scrollTo({ top: 0 }) }} className="cursor-pointer transition-colors hover:text-[#152A32]">Competitors</button>
            <button type="button" onClick={() => { openTab('research'); window.scrollTo({ top: 0 }) }} className="cursor-pointer transition-colors hover:text-[#152A32]">Research</button>
            <button type="button" onClick={goToSetup} className="cursor-pointer font-medium text-[#1F4E79] hover:underline hover:underline-offset-4">My business</button>
          </div>
        </div>
      </footer>
    </div>
  )
}
