import { cx } from './cx'

/** Minimal geometric Watchdog emblem: a framed watch-window with three comparison bars. */
export function WatchdogMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cx('shrink-0', className)}
    >
      <rect width="32" height="32" rx="8" fill="#152A32" />
      <path
        d="M7 16C9.4 11.8 12.6 9.8 16 9.8C19.4 9.8 22.6 11.8 25 16C22.6 20.2 19.4 22.2 16 22.2C12.6 22.2 9.4 20.2 7 16Z"
        stroke="#FFFDF2"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <rect x="11.5" y="16" width="2.2" height="3.2" rx="0.6" fill="#FFFDF2" />
      <rect x="14.9" y="13.2" width="2.2" height="6" rx="0.6" fill="#7FE5B6" />
      <rect x="18.3" y="14.8" width="2.2" height="4.4" rx="0.6" fill="#FFFDF2" />
    </svg>
  )
}
