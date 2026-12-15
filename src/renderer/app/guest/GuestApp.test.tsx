import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { stubBridge } from '@renderer/test/bridge'
import { GuestApp } from './GuestApp'

vi.mock('@renderer/features/camera', () => ({ CameraView: () => <div>Camera</div>, CloseHoldLayer: () => null }))

it('keeps the camera closed until the session can be read', async () => {
  const { api } = stubBridge()
  api.session.getState.mockRejectedValueOnce(new Error('IPC'))
  render(<GuestApp />)
  const retry = await screen.findByRole('button', { name: 'Tentar novamente' })
  expect(screen.queryByText('Camera')).toBeNull()
  await userEvent.click(retry)
  expect(await screen.findByText('Camera')).toBeVisible()
})
