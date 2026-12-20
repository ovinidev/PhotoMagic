import { orientedSize } from '@shared/capture'
import { CAMERA_ROTATION_DEG, CAPTURE_JPEG_QUALITY } from '@shared/constants'
import { drawCameraFrame, type FrameContext } from './drawFrame'

export type VideoFrameSource = CanvasImageSource & { videoWidth: number; videoHeight: number }

type CanvasLike = Pick<HTMLCanvasElement, 'width' | 'height' | 'toBlob'> & {
  getContext: (kind: '2d') => (FrameContext & Pick<CanvasRenderingContext2D, 'getImageData'>) | null
}

type Options = {
  rotationDeg?: number
  createCanvas?: () => CanvasLike
  nextFrame?: (video: VideoFrameSource) => Promise<void>
}

const MAX_ATTEMPTS = 5
const NEXT_FRAME_TIMEOUT_MS = 500

/** The video's next frame, or a short wait when the stream is stalled. */
function waitForNextFrame(video: VideoFrameSource): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, NEXT_FRAME_TIMEOUT_MS)
    if (video instanceof HTMLVideoElement) video.requestVideoFrameCallback(() => resolve())
  })
}

/**
 * The still taken at the shutter: the current video frame, upright and mirrored through
 * `drawCameraFrame` (the same call the preview makes), at full resolution, as a quality-95 JPEG.
 * When Chromium's GPU process crashes during the capture, the canvas is wiped and still encodes
 * without an error, as a black photo: such a still is taken again from a later frame.
 */
export async function captureStill(video: VideoFrameSource, options: Options = {}): Promise<Uint8Array> {
  const { nextFrame = waitForNextFrame } = options
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) await nextFrame(video)
    const jpeg = await encodeFrame(video, options)
    if (jpeg) return jpeg
    console.warn(`[camera] blank still, attempt ${attempt} of ${MAX_ATTEMPTS}`)
  }
  throw new Error('The still came out blank')
}

/** One still, or null when the canvas lost its pixels. */
async function encodeFrame(
  video: VideoFrameSource,
  { rotationDeg = CAMERA_ROTATION_DEG, createCanvas = () => document.createElement('canvas') }: Options,
): Promise<Uint8Array | null> {
  const source = { width: video.videoWidth, height: video.videoHeight }
  if (source.width === 0 || source.height === 0) throw new Error('The camera has not delivered a frame yet')

  const size = orientedSize(source, rotationDeg)
  const canvas = createCanvas()
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('2D canvas is not available')
  drawCameraFrame(context, video, source, rotationDeg)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error('JPEG encoding failed'))),
      'image/jpeg',
      CAPTURE_JPEG_QUALITY,
    )
  })
  // The opaque camera frame covers the whole canvas, so a transparent centre means it was wiped. Read
  // after encoding: a wiped canvas never gets its pixels back, so this covers a crash at any point before.
  const [, , , alpha] = context.getImageData(size.width >> 1, size.height >> 1, 1, 1).data
  if (alpha === 0) return null
  return new Uint8Array(await blob.arrayBuffer())
}
