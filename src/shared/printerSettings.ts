import { z } from 'zod'

/**
 * What a read of the printer finds, changing nothing: the queue in use and the printing
 * preferences Windows has saved for it now, as the driver names them (`(6x4)`, `Retrato`,
 * `Enable (Printer V.1.10 or later)`). `preferences` is `null` when they could not be read.
 */
export const printerReportSchema = z.strictObject({
  queue: z.string().max(260).nullable(),
  preferences: z
    .strictObject({
      paper: z.string().max(260).nullable(),
      orientation: z.string().max(260).nullable(),
      cut: z.string().max(260).nullable(),
    })
    .nullable(),
  detail: z.string().max(1000).nullable(),
})

export type PrinterReport = z.infer<typeof printerReportSchema>