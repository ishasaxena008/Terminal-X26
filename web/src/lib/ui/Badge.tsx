import type { ReactNode } from 'react'
import { cx } from './cx'

export type Tone = 'neutral' | 'accent' | 'danger' | 'amber' | 'green'
const tones: Record<Tone, string> = {
  neutral: 'bg-panel-2 text-ink-2 ring-line-2',
  accent: 'bg-accent-soft text-accent ring-accent/20',
  danger: 'bg-danger-soft text-danger ring-danger/20',
  amber: 'bg-amber-soft text-amber ring-amber/25',
  green: 'bg-green-soft text-green ring-green/20',
}

export function Badge({ tone = 'neutral', className, children, title }: { tone?: Tone; className?: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[0.72rem] font-medium leading-tight ring-1 ring-inset', tones[tone], className)}>
      {children}
    </span>
  )
}

export const severityTone = (s: 'low' | 'medium' | 'high'): Tone => (s === 'high' ? 'danger' : s === 'medium' ? 'amber' : 'neutral')
