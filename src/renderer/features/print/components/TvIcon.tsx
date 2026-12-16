const PATHS = {
  less: 'M5 12h14',
  more: 'M12 5v14M5 12h14',
  print: 'M7 8V3.5h10V8M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-6A1.5 1.5 0 0 1 4.5 8h15A1.5 1.5 0 0 1 21 9.5v6a1.5 1.5 0 0 1-1.5 1.5H17M7 14h10v6.5H7z',
  cancel: 'M6 6l12 12M18 6L6 18',
  newRound: 'M4 4.5V10h5.5M4.6 10A8 8 0 1 1 4 13.5',
} as const

/** Line icons of the TV print bar: one stroke weight, drawn inline because the app is offline. */
export function TvIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="size-14">
      <path d={PATHS[name]} />
    </svg>
  )
}
