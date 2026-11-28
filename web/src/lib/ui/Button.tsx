import type { ButtonHTMLAttributes } from 'react'
import { cx } from './cx'

type Variant = 'primary' | 'ghost' | 'danger' | 'success' | 'chip'
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-bg hover:bg-accent/90 font-semibold',
  ghost: 'border border-line-2 text-ink hover:bg-line/70',
  danger: 'border border-danger/40 text-danger hover:bg-danger/10',
  success: 'bg-green text-bg hover:bg-green/90 font-semibold',
  chip: 'border border-accent/35 bg-accent/5 text-accent hover:bg-accent/15 hover:border-accent/60',
}

export function Button({ variant = 'ghost', size = 'md', className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      className={cx(
        'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm',
        variants[variant],
        className,
      )}
      {...rest}
    />
  )
}
