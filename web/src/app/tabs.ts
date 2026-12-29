// Which page is showing. Kept separate from the main store so it never touches live data.
// The address bar mirrors it (#competitors, #research), so a page can be linked or refreshed.
import { create } from 'zustand'

export type Tab = 'about' | 'overview' | 'competitors' | 'research'
const TABS: Tab[] = ['about', 'overview', 'competitors', 'research']

interface TabState {
  tab: Tab
  /** competitor shown on the Competitors page (null = the biggest threat) */
  slug: string | null
}

function fromHash(): Pick<TabState, 'tab' | 'slug'> {
  const [t, slug] = window.location.hash.replace(/^#/, '').split('/')
  return { tab: (TABS as string[]).includes(t) ? (t as Tab) : 'about', slug: slug ? decodeURIComponent(slug) : null }
}

export const useTab = create<TabState>(() => fromHash())

export const openTab = (tab: Tab, slug?: string | null) => {
  useTab.setState((s) => ({ tab, slug: slug === undefined ? s.slug : slug }))
  const { slug: cur } = useTab.getState()
  const hash = tab === 'about' ? '' : tab === 'competitors' && cur ? `#competitors/${encodeURIComponent(cur)}` : `#${tab}`
  if (window.location.hash !== hash) history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`)
}

window.addEventListener('hashchange', () => useTab.setState(fromHash()))
