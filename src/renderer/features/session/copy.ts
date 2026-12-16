/** pt-BR copy of the laptop event screen (PRD §6.3). */
export const SESSION_COPY = {
  montage: 'Montagem da rodada',
  montageAlt: 'Prévia da montagem da rodada',
  montageLoading: 'Montando a prévia…',
  montageError: 'Não foi possível mostrar a prévia da montagem.',
  shutter: 'Tirar foto',
  timer: 'Timer',
  timerOptions: { 0: 'Sem timer', 5: '5 s', 10: '10 s' },
  copies: 'Cópias',
  photo: (current: number, total: number) => `Foto ${current}/${total}`,
  review: (total: number) => total === 1 ? 'A foto está pronta. Imprima ou cancele na TV.' : `As ${total} fotos estão prontas. Imprima ou cancele na TV.`,
  printing: 'Imprimindo…',
  printed: (fileName: string) => {
    const match = /^(\d{2})-(\d{2})-\d{2}/.exec(fileName)
    return match ? `Foto impressa às ${match[1]}:${match[2]}. Inicie uma nova rodada na TV.` : 'Foto impressa. Inicie uma nova rodada na TV.'
  },
  qrLive: 'QR no ar na TV.',
  /** Laptop only: shows the home screen while the event goes on. */
  goHome: 'Voltar ao início',
  continueEvent: 'Continuar evento',
  end: 'Encerrar evento',
  ending: 'Encerrando…',
  endError: 'Não foi possível encerrar o evento. Tente de novo.',
  endConfirmTitle: 'Encerrar evento?',
  endConfirmBody: 'A tela da TV será fechada e a rodada atual (ainda não impressa) será descartada. As fotos já impressas continuam salvas na pasta do evento.',
  endCancel: 'Cancelar',
  endConfirm: 'Encerrar evento',
  framing: {
    slot: (label: string) => `Enquadrar ${label}`,
    hint: 'Clique numa foto da montagem para enquadrar. Arraste para mover, use a roda do mouse para o zoom e a alça para girar.',
    tvHint: 'Toque numa foto para ajustar. Arraste para mover, faça pinça para o zoom e gire com dois dedos.',
    empty: 'As fotos aparecem aqui para enquadrar assim que forem tiradas.',
    readout: (label: string, zoom: number, rotation: number) =>
      `${label}: zoom ${zoom.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}× · giro ${rotation.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}°`,
    zoomIn: 'Aproximar',
    zoomOut: 'Afastar',
    moveUp: 'Mover para cima',
    moveDown: 'Mover para baixo',
    reset: 'Restaurar enquadramento',
  },
} as const
