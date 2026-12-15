import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

/** A QR code drawn as SVG on the device, no network (DESIGN §17). Black on white with a quiet zone. */
type Props = { text: string; label: string; className?: string; testId?: string }

export function QrCode(props: Props) {
  const [attempt, setAttempt] = useState(0)
  return <QrImage key={attempt + ':' + props.text} {...props} retry={() => setAttempt(attempt + 1)} />
}

function QrImage({ text, label, className, testId, retry }: Props & { retry: () => void }) {
  const [failed, setFailed] = useState(false)
  const [svg, setSvg] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    QRCode.toString(text, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 })
      .then((markup) => active && setSvg(markup))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [text])
  if (failed) {
    return (
      <div className={className}>
        <div className="flex h-full flex-col items-center justify-center rounded-xl bg-white text-center text-sm text-ink">
          <p role="alert">Falha ao gerar o QR Code.</p>
          <button type="button" className="min-h-16 cursor-pointer px-2 font-semibold underline" onClick={retry}>Tentar novamente</button>
        </div>
      </div>
    )
  }
  return (
    <div role={svg ? 'img' : 'status'} aria-label={svg ? label : 'Gerando QR Code'} data-testid={testId} data-qr-text={text} className={className}>
      {svg ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt="" className="block h-full w-full rounded-2xl bg-white" draggable={false} /> : null}
    </div>
  )
}
