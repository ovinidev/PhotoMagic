import { useEffect, useRef, type RefObject } from 'react'
import { CAMERA_ROTATION_DEG } from '@shared/constants'
import { drawCameraFrame } from '../utils/drawFrame'

/**
 * The live image on the TV: each new video frame is drawn through `drawCameraFrame`
 * (rotated and mirrored, the same call as the still), covering the canvas edge to edge.
 * The `<video>` only decodes; it is never shown. `videoRef` lets the shutter and the laptop preview
 * read the same element.
 */
export function CameraPreview({
  stream,
  videoRef,
  rotationDeg = CAMERA_ROTATION_DEG,
}: {
  stream: MediaStream
  videoRef: RefObject<HTMLVideoElement | null>
  rotationDeg?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    // Opaque backing store skips per-frame alpha compositing on 4K streams.
    const context = canvas?.getContext('2d', { alpha: false })
    if (!video || !canvas || !context) return

    video.srcObject = stream
    // Explicit play, not `autoplay`: Chromium pauses muted autoplay videos it considers off screen.
    video.play().catch(() => {})

    let frame = 0
    const draw = () => {
      frame = video.requestVideoFrameCallback(draw)
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0) return
      // Cap backing store at 1x logical TV pixels (1080x1920) so 4K/HiDPI displays do not
      // multiply 2D canvas fill rate per frame; captureStill still reads the full video frame.
      const width = Math.round(canvas.clientWidth)
      const height = Math.round(canvas.clientHeight)
      if (width === 0 || height === 0) return
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      drawCameraFrame(context, video, { width: video.videoWidth, height: video.videoHeight }, rotationDeg, { width, height })
    }
    frame = video.requestVideoFrameCallback(draw)

    return () => {
      video.cancelVideoFrameCallback(frame)
      video.pause()
      video.srcObject = null
    }
  }, [stream, rotationDeg, videoRef])

  return (
    <>
      <video ref={videoRef} muted playsInline className="pointer-events-none absolute size-px opacity-0" aria-hidden />
      <canvas ref={canvasRef} data-testid="camera-preview" className="absolute inset-0 h-full w-full" aria-label="Imagem da câmera" />
    </>
  )
}
