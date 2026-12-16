import { render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CameraPreview } from './CameraPreview'

describe('CameraPreview', () => {
  const originalDpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
  const originalRvfc = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'requestVideoFrameCallback')
  const originalCancelRvfc = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'cancelVideoFrameCallback')

  afterEach(() => {
    vi.restoreAllMocks()
    if (originalDpr) Object.defineProperty(window, 'devicePixelRatio', originalDpr)
    if (originalRvfc) {
      Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', originalRvfc)
    } else {
      Reflect.deleteProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback')
    }
    if (originalCancelRvfc) {
      Object.defineProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback', originalCancelRvfc)
    } else {
      Reflect.deleteProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback')
    }
  })

  it('uses an opaque 2D context and caps canvas backing store to 1x logical size on 4K/HiDPI displays', () => {
    let scheduledFrame: (() => void) | null = null
    const cancelVideoFrameCallback = vi.fn()
    const requestVideoFrameCallback = vi.fn((cb: () => void) => {
      scheduledFrame = cb
      return 1
    })

    const ctx = {
      setTransform: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D

    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })

    Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', {
      value: requestVideoFrameCallback,
      configurable: true,
    })
    Object.defineProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback', {
      value: cancelVideoFrameCallback,
      configurable: true,
    })

    const videoRef = createRef<HTMLVideoElement>()
    const stream = {} as MediaStream

    const { unmount } = render(<CameraPreview stream={stream} videoRef={videoRef} />)

    expect(getContextSpy).toHaveBeenCalledWith('2d', { alpha: false })

    const video = videoRef.current!
    const canvas = screen.getByTestId('camera-preview') as HTMLCanvasElement
    Object.defineProperty(video, 'readyState', { value: HTMLMediaElement.HAVE_CURRENT_DATA, configurable: true })
    Object.defineProperty(video, 'videoWidth', { value: 3840, configurable: true })
    Object.defineProperty(video, 'videoHeight', { value: 2160, configurable: true })
    Object.defineProperty(canvas, 'clientWidth', { value: 1080, configurable: true })
    Object.defineProperty(canvas, 'clientHeight', { value: 1920, configurable: true })

    expect(scheduledFrame).not.toBeNull()
    scheduledFrame!()

    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1920)
    expect(ctx.drawImage).toHaveBeenCalledWith(video, 0, 0, 3840, 2160)

    unmount()
    expect(cancelVideoFrameCallback).toHaveBeenCalled()
  })
})
