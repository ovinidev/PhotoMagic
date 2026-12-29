import { describe, expect, it } from 'vitest'
import { SHEET } from '../constants'
import { printedSizeCm } from './printSize'
import { TWO_STRIPS_CLIENT_BOXES } from './seed'

describe('printedSizeCm', () => {
  it('measures 300 px as one inch', () => {
    const size = printedSizeCm({ left: 100, top: 100, width: 300, height: 600 })
    expect(size.width).toBeCloseTo(2.54)
    expect(size.height).toBeCloseTo(5.08)
  })

  it('gives the client boxes about 3.0 × 4.5 cm on top and 5.1 × 3.4 cm below', () => {
    const sizes = TWO_STRIPS_CLIENT_BOXES.map((box) => printedSizeCm(box)).map(({ width, height }) => [width.toFixed(1), height.toFixed(1)])
    expect(sizes).toEqual([['3.0', '4.5'], ['3.0', '4.5'], ['3.0', '4.5'], ['5.1', '3.4'], ['5.1', '3.4']])
  })

  it('leaves out what falls off the 6×4" paper', () => {
    const full = printedSizeCm({ left: 0, top: 0, width: SHEET.width, height: SHEET.height })
    expect(full.width).toBeCloseTo(15.24)
    expect(full.height).toBeCloseTo(10.16)
    expect(printedSizeCm({ left: -500, top: 100, width: 300, height: 300 }).width).toBe(0)
  })
})
