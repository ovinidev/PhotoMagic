import type { ShareState } from '@shared/ipc'

/** pt-BR copy of the offline photo download (DESIGN §17). */
export const SHARE_COPY = {
  panelTitle: 'Baixe sua foto no celular',
  stepWifi: '1. Conecte-se ao Wi-Fi',
  stepScan: (step: number) => `${step}. Escaneie para baixar`,
  wifiAlt: (ssid: string) => `QR code para entrar no Wi-Fi ${ssid}`,
  linkAlt: 'QR code para baixar a foto',
  noInternet: 'Rede local da festa, sem internet',
  gallery: {
    title: 'Galeria do evento no celular',
    caption: 'Escaneie para ver e baixar todas as fotos desta festa',
    alt: 'QR code da galeria do evento',
    wifiTitle: 'Wi-Fi da festa',
    wifiAlt: (ssid: string) => `QR code para entrar no Wi-Fi ${ssid}`,
  },
  loading: 'Carregando…',
  loadError: 'Não foi possível carregar as configurações da foto no celular',
  settings: {
    title: 'Foto no celular',
    description: 'Os convidados baixam a montagem pelo Wi-Fi da festa, sem internet.',
    enabled: 'Mostrar QR code para baixar a foto',
    port: 'Porta',
    host: 'Endereço do notebook',
    hostHint: 'Deixe vazio para detectar. Hotspot do Windows: 192.168.137.1',
    ssid: 'Nome do Wi-Fi (SSID)',
    password: 'Senha do Wi-Fi',
    security: 'Segurança',
    securities: { WPA: 'WPA/WPA2', WEP: 'WEP', nopass: 'Sem senha' },
    hidden: 'Rede oculta',
    open: 'Configurar',
    close: 'Fechar',
    save: 'Salvar',
    saved: 'Salvo',
    useHotspot: 'Usar Hotspot do Windows',
    hotspotHint: 'O nome e a senha precisam ser iguais aos do Hotspot móvel do Windows.',
    hotspotReading: 'Lendo o Hotspot do Windows…',
    hotspotFilled: 'Nome e senha copiados do Hotspot do Windows. Clique em Salvar.',
    hotspotOff: 'Nome e senha copiados, mas o Hotspot do Windows está desligado. Ligue-o e clique em Salvar.',
    hotspotAutoFailedShort: 'O Hotspot do Windows não ligou. Veja em Configurar.',
    hotspotAutoFailed: 'Não foi possível ligar o Hotspot do Windows sozinho. Ligue o Hotspot móvel nas Configurações do Windows e, em Configurar, clique em Usar Hotspot do Windows.',
    hotspotUnavailable: 'Não foi possível ler o Hotspot do Windows. Confira o Hotspot móvel nas Configurações ou digite o nome e a senha.',
    wpaPassword: 'A senha WPA precisa ter de 8 a 63 caracteres, sem acentos nem emoji.',
    invalid: 'Confira a porta (1024 a 65535) e o endereço (ex.: 192.168.137.1)',
  },
  status: (state: ShareState): string => {
    if (state.status === 'off') return 'Desligado'
    if (state.status === 'running') return `Ativo em http://${state.host}:${state.port}`
    if (state.error === 'no-address') return 'Sem rede local. Ligue o hotspot ou conecte ao roteador'
    if (state.error === 'port-in-use') return `A porta ${state.port} já está em uso`
    return 'Não foi possível iniciar'
  },
} as const
