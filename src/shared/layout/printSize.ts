import { PRINTABLE_AREA, PRINT_MARGIN, SHEET } from '../constants'
import type { Rect } from './geometry'

const CM_PER_INCH = 2.54

/**
 * The size a photo box has on paper, in cm. The sheet prints 1:1 at its DPI (DESIGN §10), so a box
 * measures its pixels over the DPI; what lies past the printable area falls off the paper.
 */
export function printedSizeCm({ left, top, width, height }: Rect): { width: number; height: number } {
  const visible = (start: number, length: number, margin: number, area: number) =>
    Math.max(0, Math.min(start + length, margin + area) - Math.max(start, margin))
  const cm = (pixels: number) => (pixels / SHEET.dpi) * CM_PER_INCH
  return {
    width: cm(visible(left, width, PRINT_MARGIN.x, PRINTABLE_AREA.width)),
    height: cm(visible(top, height, PRINT_MARGIN.y, PRINTABLE_AREA.height)),
  }
}
