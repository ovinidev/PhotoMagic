import type { RoundPhase } from '@shared/ipc'

export type PrintProgress =
  /** Not printing: the plain sheet preview (`review`, or a failure with the existing error copy). */
  | { kind: 'idle' }
  | { kind: 'job'; stage: 'saving' | 'sending' | 'done'; value: number }

/** The print job, in order: compose and write the JPG, hand it to the printer, the printer's answer. */
const STAGES = 3

/**
 * Maps the round phase main reports (DESIGN §10, §14) to the static progress bar. Completion is only
 * ever `printed`: a step in flight caps below 100%, and a failure falls back to the existing error
 * screen instead of a full bar.
 */
export function printProgress(phase: RoundPhase): PrintProgress {
  switch (phase.kind) {
    case 'printing':
      return phase.step === 'saving'
        ? { kind: 'job', stage: 'saving', value: 1 / STAGES }
        : { kind: 'job', stage: 'sending', value: 2 / STAGES }
    case 'printed':
      return { kind: 'job', stage: 'done', value: 1 }
    case 'capturing':
    case 'review':
    case 'print-failed':
      return { kind: 'idle' }
  }
}
