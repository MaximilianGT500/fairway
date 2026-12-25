import type { ReactNode } from 'react'
import { cx } from './cx.ts'

export type Tone = 'ok' | 'wait' | 'fail' | 'off'

export const TONE_TEXT: Record<Tone, string> = { ok: 'text-good', wait: 'text-wait', fail: 'text-fail', off: 'text-faint' }

const SHAPES: Record<Tone, ReactNode> = {
  ok: <circle cx="6" cy="6" r="4" fill="currentColor" stroke="none" />,
  wait: (
    <>
      <circle cx="6" cy="6" r="4.75" />
      <path d="M6 3.6V6l1.7 1.3" />
    </>
  ),
  fail: <path d="m2.75 2.75 6.5 6.5M9.25 2.75l-6.5 6.5" strokeWidth="1.9" />,
  off: <circle cx="6" cy="6" r="4.25" strokeDasharray="1.4 2.4" />,
}

export function StatusMark({ tone, title, label = true, className }: { tone: Tone; title: string; label?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 whitespace-nowrap', className)}>
      <svg
        viewBox="0 0 12 12"
        width="12"
        height="12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        aria-hidden="true"
        className={cx('shrink-0', TONE_TEXT[tone])}
      >
        {SHAPES[tone]}
      </svg>
      <span className={label ? (tone === 'off' ? 'text-soft' : undefined) : 'sr-only'}>{title}</span>
    </span>
  )
}

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" fill="currentColor">
      <path d="M2 2h16l-3.2 4.8H6.8V18H2z" />
      <path d="M9 9.2h7l-3.2 4.8H9z" fillOpacity=".5" />
    </svg>
  )
}
