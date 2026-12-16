import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@renderer/shared/utils/cn'

/**
 * Laptop button (shadcn pattern). Black filled primary, ghost secondary. `default` size keeps the 44 px
 * touch target; `sm` is the 32 px desktop size of dense tool screens (the slot editor, DESIGN §7).
 */
export const buttonVariants = cva(
  [
    'inline-flex cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-field)]',
    'font-medium whitespace-nowrap',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
    'disabled:cursor-not-allowed',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-ink hover:bg-primary/85 disabled:bg-ink/10 disabled:text-ink-soft',
        ghost: 'border border-ink/20 bg-bg-raised text-ink hover:border-ink/40 hover:bg-bg disabled:border-line disabled:bg-transparent disabled:text-ink-soft/70',
        danger: 'bg-danger text-primary-ink hover:bg-danger/90 disabled:opacity-50',
      },
      size: {
        default: 'min-h-11 min-w-11 px-5 text-sm font-semibold',
        sm: 'h-8 min-w-8 px-3 text-[13px]',
      },
    },
    defaultVariants: { variant: 'primary', size: 'default' },
  },
)

export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
