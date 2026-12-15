import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { QrCode } from './QrCode'

const generate = vi.hoisted(() => vi.fn<() => Promise<string>>())
vi.mock('qrcode', () => ({ default: { toString: generate } }))

it('announces an image only after a successful QR retry', async () => {
  generate.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce('<svg/>')
  render(<QrCode label="Foto" text="localhost" />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Falha ao gerar')
  expect(screen.queryByRole('img')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }))
  expect(await screen.findByRole('img', { name: 'Foto' })).toBeInTheDocument()
})
