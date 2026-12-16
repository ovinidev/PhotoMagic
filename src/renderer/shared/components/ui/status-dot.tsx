import { cn } from '@renderer/shared/utils/cn'

const TONE = {
  ok: 'bg-ok ring-ok/15',
  danger: 'bg-danger ring-danger/15',
  neutral: 'bg-ink-soft/50 ring-ink-soft/10',
} as const

/** Laptop status marker beside a status line. The text always says the same thing, so it is decorative. */
export function StatusDot({ tone }: { tone: keyof typeof TONE }) {
  return <span aria-hidden className={cn('mt-2 size-2 shrink-0 rounded-full ring-4', TONE[tone])} />
}
