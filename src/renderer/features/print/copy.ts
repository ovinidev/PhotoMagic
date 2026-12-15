import type { PrintFailureReason, PrinterStatus } from '@shared/ipc'

/** pt-BR copy of printing, on the TV and on the laptop (PRD §6.5, DESIGN §10). */
export const PRINT_COPY = {
  print: 'Imprimir',
  cancel: 'Cancelar',
  more: 'Mais',
  less: 'Menos',
  again: 'Imprimir novamente',
  newRound: 'Nova rodada',
  retry: 'Tentar novamente',
  /** The print animation's line for each real job stage (DESIGN §14). */
  stage: {
    saving: 'Preparando sua foto…',
    sending: 'Imprimindo…',
    done: 'Sua foto está pronta!',
  },
  progress: 'Progresso da impressão',
  previewAlt: 'Prévia da montagem',
  previewLoading: 'Montando a prévia…',
  previewError: 'Não foi possível mostrar a prévia',
  failures: {
    offline: 'Impressora desligada',
    'no-paper': 'Impressora sem papel',
    'no-ribbon': 'Impressora sem ribbon',
    paused: 'A fila da impressora está pausada no Windows',
    'printer-error': 'A impressora informou um erro',
    'not-found': 'Impressora DS-RX1 não encontrada',
    'cut-unavailable': 'Não foi possível ajustar o corte da impressora',
    unreported: 'Não foi possível imprimir. O driver não informou papel nem ribbon',
    failed: 'Não foi possível imprimir',
    'save-failed': 'Não foi possível salvar a montagem',
  } satisfies Record<PrintFailureReason, string>,
  /** The printer line on the laptop and the warning on the TV (DESIGN §10). */
  status: {
    checking: 'Verificando a impressora…',
    ready: 'Impressora pronta',
    offline: 'Impressora desligada',
    'no-paper': 'Impressora sem papel',
    'no-ribbon': 'Impressora sem ribbon',
    paused: 'A fila da impressora está pausada no Windows',
    error: 'A impressora informou um erro',
    'not-found': 'Impressora DS-RX1 não encontrada',
    unknown: 'O driver não informou papel nem ribbon',
  } satisfies Record<PrinterStatus['kind'] | 'checking', string>,
  /** The spooler's or driver's own words, for whoever supports the operator. Laptop only. */
  technicalDetail: (detail: string) => `Detalhe técnico: ${detail}`,
  /** Shown on the laptop when DS-RX1 is not found, pointing the operator to the diagnostic log. */
  notFoundHint: 'Abra Impressora → Configurar → Pasta de diagnóstico e envie o arquivo print.log para o suporte.',
  /** Under a print failure on the TV: the montage is safe; the file name stays on the laptop. */
  savedKept: 'Sua foto está guardada.',
} as const

/** `1 Cópia`, `2 Cópias` (RF10). */
export function copiesLabel(copies: number): string {
  return `${copies} ${copies === 1 ? 'Cópia' : 'Cópias'}`
}

/** pt-BR copy of the printer screen (DESIGN §10). */
export const PRINTER_SETTINGS_COPY = {
  title: 'Impressora',
  open: 'Configurar',
  description: 'O app usa diretamente as Preferências de Impressão do Windows na DS-RX1 (papel, orientação e corte de 2").',
  readTitle: 'O que está salvo na impressora agora',
  read: 'Ler impressora',
  reading: 'Lendo…',
  openLogs: 'Pasta de diagnóstico',
  openingLogs: 'Abrindo…',
  logsOpened: 'Pasta de diagnóstico aberta. Envie o arquivo print.log para o suporte.',
  logsError: 'Não foi possível abrir a pasta de diagnóstico.',
  notFoundHelp: 'Impressora DS-RX1 não encontrada. Clique em "Pasta de diagnóstico" e envie o arquivo print.log para o suporte.',
  disconnected: 'Impressora não conectada',
  disconnectedHint: 'Conecte a impressora DS-RX1 e clique em "Ler impressora" para tentar novamente.',
  readHint: 'Só lê. Não imprime nem muda nada.',
  readError: 'Não foi possível ler a impressora.',
  queue: 'Impressora',
  noQueue: 'Nenhuma DS-RX1 encontrada',
  paper: 'Papel',
  orientation: 'Orientação',
  savedCut: 'Corte de 2"',
  close: 'Fechar',
} as const
