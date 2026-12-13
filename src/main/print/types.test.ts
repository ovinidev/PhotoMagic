import { describe, expect, it } from 'vitest'
import { ticketFor } from './types'

describe('ticketFor (RF11)', () => {
  it('builds a ticket without overriding driver cut settings', () => {
    expect(ticketFor('C:\\a.jpg', 2)).toEqual({ jpegPath: 'C:\\a.jpg', copies: 2 })
  })
})