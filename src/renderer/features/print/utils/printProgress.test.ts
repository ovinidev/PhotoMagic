import { describe, expect, it } from 'vitest'
import type { RoundPhase } from '@shared/ipc'
import { printProgress } from './printProgress'

describe('printProgress (print status → progress)', () => {
  it('shows no job before Imprimir', () => {
    expect(printProgress({ kind: 'capturing' })).toEqual({ kind: 'idle' })
    expect(printProgress({ kind: 'review' })).toEqual({ kind: 'idle' })
  })

  it('saving shows a third of the bar', () => {
    expect(printProgress({ kind: 'printing', step: 'saving' })).toEqual({ kind: 'job', stage: 'saving', value: 1 / 3 })
  })

  it('sending shows two thirds, still running', () => {
    expect(printProgress({ kind: 'printing', step: 'sending' })).toEqual({ kind: 'job', stage: 'sending', value: 2 / 3 })
  })

  it('only printed fills the bar', () => {
    expect(printProgress({ kind: 'printed', fileName: '21-45-08.jpg' })).toEqual({ kind: 'job', stage: 'done', value: 1 })
  })

  it('never reports completion for a step in flight or a failure', () => {
    const phases: RoundPhase[] = [
      { kind: 'printing', step: 'saving' },
      { kind: 'printing', step: 'sending' },
      { kind: 'print-failed', reason: 'no-paper', detail: 'simulated', fileName: '21-45-08.jpg' },
      { kind: 'print-failed', reason: 'save-failed', detail: 'disk full', fileName: null },
    ]
    for (const phase of phases) {
      const progress = printProgress(phase)
      if (progress.kind === 'job') expect(progress.value).toBeLessThan(1)
    }
  })

  it('hands a failure back to the existing error screen', () => {
    expect(printProgress({ kind: 'print-failed', reason: 'offline', detail: '', fileName: '21-45-08.jpg' })).toEqual({ kind: 'idle' })
  })
})
