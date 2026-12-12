import { describe, expect, it } from 'vitest'
import { ticketFor } from './types'

describe('ticketFor (RF11)', () => {
  it('builds a ticket for 2 tiras without overriding driver cut settings', () => {
    expect(ticketFor('C:\\a.jpg', 2, 'two-strips')).toEqual({ jpegPath: 'C:\\a.jpg', copies: 2, mode: 'two-strips' })
  })

  it('builds a ticket for 1 tira without overriding driver cut settings', () => {
    expect(ticketFor('C:\\a.jpg', 1, 'one-strip')).toEqual({ jpegPath: 'C:\\a.jpg', copies: 1, mode: 'one-strip' })
  })
})