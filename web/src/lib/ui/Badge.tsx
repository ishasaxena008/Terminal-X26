import type { ReactNode } from 'react'
import { cx } from './cx'

export type Tone = 'neutral' | 'accent' | 'danger' | 'amber' | 'green'
const tones: Record<Tone, string> = {
  neutral: 'bg-line text-ink-2 border-line-2',
  accent: 'bg-accent/10 text-accent border-accent/30',
  danger: 'bg-danger/10 text-danger border-danger/30',
  amber: 'bg-amber/10 text-amber border-amber/30',
  green: 'bg-green/10 text-green border-green/30',
}

export function Badge({ tone = 'neutral', className, children, title }: { tone?: Tone; className?: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[0.7rem] font-semibold leading-none', tones[tone], className)}>
      {children}
    </span>
  )
}

export const severityTone = (s: 'low' | 'medium' | 'high'): Tone => (s === 'high' ? 'danger' : s === 'medium' ? 'amber' : 'neutral')
