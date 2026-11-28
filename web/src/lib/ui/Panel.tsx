import type { HTMLAttributes, ReactNode } from 'react'
import { cx } from './cx'

interface Props extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode
  actions?: ReactNode
  bodyClassName?: string
}

/** White card on the paper background. Depth comes from a shadow ring, not a border. */
export function Panel({ title, actions, className, bodyClassName, children, ...rest }: Props) {
  return (
    <section
      className={cx('flex min-h-0 flex-col rounded-xl border border-transparent bg-panel shadow-[var(--shadow-card)]', className)}
      {...rest}
    >
      {(title || actions) && (
        <header className="flex min-h-11 items-center justify-between gap-3 border-b border-line px-4 py-2">
          <h2 className="truncate text-[0.9rem] font-semibold text-ink">{title}</h2>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('min-h-0 flex-1', bodyClassName)}>{children}</div>
    </section>
  )
}
