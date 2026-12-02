import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stubBridge, type BridgeStub } from '@renderer/test/bridge'
import { CameraView } from './CameraView'

class FakeMediaDevices extends EventTarget {
  enumerateDevices = vi.fn(async () => [] as MediaDeviceInfo[])
  getUserMedia = vi.fn<MediaDevices['getUserMedia']>()
}

function liveStream() {
  const track = Object.assign(new EventTarget(), {
    label: 'Logitech MX Brio',
    stop: vi.fn(),
    getSettings: () => ({ deviceId: 'brio', width: 1920, height: 1080 }),
  })
  return { track, stream: { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream }
}

const brio = { deviceId: 'brio', kind: 'videoinput', label: 'Logitech MX Brio' } as MediaDeviceInfo

let media: FakeMediaDevices
let bridge: BridgeStub

beforeEach(() => {
  media = new FakeMediaDevices()
  Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true })
  // jsdom has no canvas: the preview simply does not draw.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  bridge = stubBridge()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CameraView', () => {
  it('shows the loading state, then the live preview, and reports both to main', async () => {
    const { stream } = liveStream()
    media.enumerateDevices.mockResolvedValue([brio])
    media.getUserMedia.mockResolvedValue(stream)
    render(<CameraView />)

    expect(screen.getByText('Abrindo a câmera…')).toBeInTheDocument()
    expect(await screen.findByTestId('camera-preview')).toBeInTheDocument()
    expect(bridge.api.camera.report).toHaveBeenCalledWith({ kind: 'starting' })
    // The report is a passive effect: it may run just after the DOM shows the state.
    await waitFor(() => expect(bridge.api.camera.report).toHaveBeenLastCalledWith({ kind: 'live', label: 'Logitech MX Brio', width: 1920, height: 1080 }))
  })

  it('explains a missing camera in pt-BR and opens it when one is plugged in', async () => {
    render(<CameraView />)
    expect(await screen.findByText('Nenhuma câmera encontrada')).toBeInTheDocument()
    // The report is a passive effect: it may run just after the DOM shows the state.
    await waitFor(() => expect(bridge.api.camera.report).toHaveBeenLastCalledWith({ kind: 'error', reason: 'not-found' }))

    const { stream } = liveStream()
    media.enumerateDevices.mockResolvedValue([brio])
    media.getUserMedia.mockResolvedValue(stream)
    act(() => {
      media.dispatchEvent(new Event('devicechange'))
    })
    expect(await screen.findByTestId('camera-preview')).toBeInTheDocument()
  })

  it('shows the permission error with a 64 px retry button that tries again', async () => {
    media.enumerateDevices.mockResolvedValue([brio])
    media.getUserMedia.mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    render(<CameraView />)

    const retry = await screen.findByRole('button', { name: 'Tentar novamente' })
    expect(screen.getByText('Sem permissão para usar a câmera')).toBeInTheDocument()
    expect(retry).toHaveClass('min-h-16', 'min-w-16', 'cursor-pointer')

    await userEvent.click(retry)
    await waitFor(() => expect(media.getUserMedia).toHaveBeenCalledTimes(2))
  })

  it('reports connected cameras and switches live when the preferred camera changes', async () => {
    const c922 = { deviceId: 'c922', kind: 'videoinput', label: 'c922 Pro Stream Webcam' } as MediaDeviceInfo
    const brioStream = liveStream()
    const c922Track = Object.assign(new EventTarget(), {
      label: 'c922 Pro Stream Webcam',
      stop: vi.fn(),
      getSettings: () => ({ deviceId: 'c922', width: 1920, height: 1080 }),
    })
    const c922Stream = { getTracks: () => [c922Track], getVideoTracks: () => [c922Track] } as unknown as MediaStream
    media.enumerateDevices.mockResolvedValue([brio, c922])
    media.getUserMedia.mockResolvedValueOnce(brioStream.stream).mockResolvedValueOnce(c922Stream)

    render(<CameraView />)
    await screen.findByTestId('camera-preview')
    await waitFor(() =>
      expect(bridge.api.camera.reportDevices).toHaveBeenLastCalledWith({
        devices: [
          { deviceId: 'brio', label: 'Logitech MX Brio' },
          { deviceId: 'c922', label: 'c922 Pro Stream Webcam' },
        ],
        activeDeviceId: 'brio',
      }),
    )

    act(() => {
      bridge.pushCameraSelection({
        devices: [
          { deviceId: 'brio', label: 'Logitech MX Brio' },
          { deviceId: 'c922', label: 'c922 Pro Stream Webcam' },
        ],
        activeDeviceId: 'brio',
        preferred: { deviceId: 'c922', label: 'c922 Pro Stream Webcam' },
      })
    })

    await waitFor(() => expect(bridge.api.camera.report).toHaveBeenLastCalledWith({ kind: 'live', label: 'c922 Pro Stream Webcam', width: 1920, height: 1080 }))
    expect(brioStream.track.stop).toHaveBeenCalled()
  })

  it('ignores a stale devicechange enumeration that resolves after unmount', async () => {
    const { stream } = liveStream()
    media.enumerateDevices.mockResolvedValueOnce([brio])
    media.getUserMedia.mockResolvedValue(stream)
    const { unmount } = render(<CameraView />)
    await screen.findByTestId('camera-preview')
    await waitFor(() => expect(bridge.api.camera.reportDevices).toHaveBeenCalledTimes(1))

    let resolveDevices!: (value: MediaDeviceInfo[]) => void
    media.enumerateDevices.mockImplementationOnce(() => new Promise((resolve) => { resolveDevices = resolve }))
    act(() => {
      media.dispatchEvent(new Event('devicechange'))
    })
    unmount()
    await act(async () => {
      resolveDevices([brio])
      await Promise.resolve()
    })
    expect(bridge.api.camera.reportDevices).toHaveBeenCalledTimes(1)
  })

  it('turns an unplugged camera into the disconnected warning', async () => {
    const { stream, track } = liveStream()
    media.enumerateDevices.mockResolvedValue([brio])
    media.getUserMedia.mockResolvedValue(stream)
    render(<CameraView />)
    await screen.findByTestId('camera-preview')

    act(() => {
      track.dispatchEvent(new Event('ended'))
    })
    expect(await screen.findByText('A câmera foi desconectada')).toBeInTheDocument()
    // The report is a passive effect: it may run just after the DOM shows the state.
    await waitFor(() => expect(bridge.api.camera.report).toHaveBeenLastCalledWith({ kind: 'error', reason: 'disconnected' }))
  })
})
