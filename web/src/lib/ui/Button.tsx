import type { ButtonHTMLAttributes } from 'react'
import { cx } from './cx'

type Variant = 'primary' | 'ghost' | 'danger' | 'success' | 'chip' | 'quiet'
const variants: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-ink/85 font-medium',
  ghost: 'bg-panel text-ink shadow-[var(--shadow-card)] hover:bg-panel-2',
  danger: 'bg-panel text-danger shadow-[var(--shadow-card)] hover:bg-danger-soft',
  success: 'bg-[#7FE5B6] text-ink hover:bg-[#6CDCA8] font-medium',
  chip: 'bg-panel text-ink shadow-[var(--shadow-card)] hover:bg-accent-soft hover:text-accent',
  quiet: 'text-ink-2 hover:bg-ink/5 hover:text-ink',
}

/** Presses to 0.96 (never when disabled). Pass `static` to opt out of the press motion. */
export function Button({ variant = 'ghost', size = 'md', static: isStatic, className, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; static?: boolean }) {
  return (
    <button
      className={cx(
        'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-transparent',
        'transition-[background-color,color,scale] duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-45',
        !isStatic && 'motion-safe:enabled:active:scale-[0.96]',
        size === 'sm' ? 'h-7 px-2.5 text-[0.8rem]' : 'h-9 px-3.5 text-sm',
        variants[variant],
        className,
      )}
      {...rest}
    />
  )
}
