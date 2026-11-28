import type { HTMLAttributes, ReactNode } from 'react'
import { cx } from './cx'

interface Props extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode
  actions?: ReactNode
  bodyClassName?: string
}

export function Panel({ title, actions, className, bodyClassName, children, ...rest }: Props) {
  return (
    <section className={cx('flex min-h-0 flex-col rounded-xl border border-line bg-panel', className)} {...rest}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <h2 className="text-[0.8rem] font-semibold uppercase tracking-[0.12em] text-ink-2">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('min-h-0 flex-1', bodyClassName)}>{children}</div>
    </section>
  )
}
