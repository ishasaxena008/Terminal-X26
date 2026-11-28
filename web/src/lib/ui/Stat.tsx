import type { ReactNode } from 'react'
import { cx } from './cx'

/** Big number + label. `delta` > 0 is shown as ↑ in `upTone` (default danger: higher threat is bad). */
export function Stat({ label, value, delta, upTone = 'text-danger', downTone = 'text-green', className }: {
  label?: ReactNode; value: ReactNode; delta?: number | null; upTone?: string; downTone?: string; className?: string
}) {
  return (
    <div className={cx('flex flex-col', className)}>
      {label && <span className="text-[0.72rem] font-medium uppercase tracking-wider text-ink-3">{label}</span>}
      <span className="flex items-baseline gap-1.5">
        <span className="tnum text-4xl font-bold leading-none tracking-tight">{value}</span>
        {delta != null && delta !== 0 && (
          <span className={cx('tnum text-sm font-semibold', delta > 0 ? upTone : downTone)}>
            {delta > 0 ? '↑' : '↓'}{Math.abs(delta)}
          </span>
        )}
      </span>
    </div>
  )
}
