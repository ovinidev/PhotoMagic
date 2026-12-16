import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DisplayState, TemplateInfo, Templates } from '@shared/ipc'
import { guideBoxes, TWO_STRIPS_SEED } from '@shared/layout'
import { eventState, stubBridge } from '@renderer/test/bridge'
import { CreateEventForm } from './CreateEventForm'

const tv = { id: 2, primary: false, x: 1920, y: 0, width: 1080, height: 1920 }
const PORTRAIT: DisplayState = { guest: { kind: 'portrait', display: tv }, tv: { kind: 'closed' } }
const LANDSCAPE: DisplayState = { guest: { kind: 'landscape-external', display: { ...tv, width: 1920, height: 1080 } }, tv: { kind: 'closed' } }
const info = (fileName: string): TemplateInfo => ({ fileName, width: 1844, height: 1240, preview: new Uint8Array([1]) })
const WITH_TEMPLATE: Templates = info('Festa.png')

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})

const start = () => screen.getByRole('button', { name: 'Iniciar evento' })
const file = (name: string) => new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' })

describe('CreateEventForm (RF01, RF04)', () => {
  it('enables Iniciar evento with a valid name, the template and a portrait TV, and starts the event', async () => {
    const { api } = stubBridge({
      display: { getState: () => Promise.resolve(PORTRAIT) },
      template: { getAll: () => Promise.resolve(WITH_TEMPLATE) },
    })
    render(<CreateEventForm />)
    expect(await screen.findByAltText('Template')).toBeInTheDocument()
    expect(start()).toBeDisabled()

    await userEvent.type(screen.getByLabelText('Nome do evento'), 'Aniversário AJ')
    expect(screen.getByText('As montagens ficam na Área de Trabalho, na pasta Foto mágica\\Aniversário AJ.')).toBeInTheDocument()
    await waitFor(() => expect(start()).toBeEnabled())
    await userEvent.click(start())
    expect(api.event.start).toHaveBeenCalledWith({ name: 'Aniversário AJ' })
  })

  it('starts with no template on the plain white default sheet with the standard boxes (PRD §6.1)', async () => {
    const { api } = stubBridge({ display: { getState: () => Promise.resolve(PORTRAIT) } })
    render(<CreateEventForm />)
    const sheet = await screen.findByTestId('template-default')
    expect(sheet.querySelectorAll('rect')).toHaveLength(5)
    expect(screen.getByText('Fundo branco (padrão) · 1844 × 1240 px')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Nome do evento'), 'Festa')
    await waitFor(() => expect(start()).toBeEnabled())
    await userEvent.click(start())
    expect(api.event.start).toHaveBeenCalledWith({ name: 'Festa' })
  })

  it('draws the fixed boxes in use over the template preview, and reads them again on a new layout revision (DESIGN §6)', async () => {
    const moved = guideBoxes().map((box) => (box.id === 'bottom-2' ? { ...box, rect: { ...box.rect, left: 900 } } : box))
    const { api } = stubBridge({
      template: { getAll: () => Promise.resolve(WITH_TEMPLATE) },
      layout: { getBoxes: () => Promise.resolve({ boxes: moved, defaults: [...guideBoxes()] }) },
    })
    const { rerender } = render(<CreateEventForm layoutRevision={0} />)
    await screen.findByAltText('Template')
    await waitFor(() => expect(screen.getByTestId('guide-bottom-2').getAttribute('x')).toBe('900'))
    const reads = api.layout.getBoxes.mock.calls.length
    api.layout.get.mockResolvedValue(TWO_STRIPS_SEED.map((slot) => ({ ...slot, hidden: slot.id === 'top-2' })))
    rerender(<CreateEventForm layoutRevision={1} />)
    await waitFor(() => expect(screen.queryByTestId('guide-top-2')).toBeNull())
    expect(screen.getByTestId('guide-bottom-2')).toBeInTheDocument()
    await waitFor(() => expect(api.layout.getBoxes.mock.calls.length).toBeGreaterThan(reads))
  })

  it.each([
    ['   ', null],
    ['CON', 'Esse nome é reservado pelo Windows. Escolha outro.'],
    ['Festa: 15', 'O nome não pode ter \\ / : * ? " < > |'],
  ])('keeps Iniciar evento disabled for the name %j', async (name, message) => {
    stubBridge({ display: { getState: () => Promise.resolve(PORTRAIT) }, template: { getAll: () => Promise.resolve(WITH_TEMPLATE) } })
    render(<CreateEventForm />)
    await userEvent.type(screen.getByLabelText('Nome do evento'), name)
    if (message) expect(screen.getByText(message)).toBeInTheDocument()
    expect(start()).toBeDisabled()
  })

  it('shows the size read for a wrong template and keeps Iniciar evento disabled', async () => {
    const { api } = stubBridge({
      display: { getState: () => Promise.resolve(PORTRAIT) },
      template: { import: () => Promise.resolve({ ok: false as const, reason: 'size' as const, width: 1200, height: 1800 }) },
    })
    render(<CreateEventForm />)
    expect(await screen.findByTestId('template-default')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Nome do evento'), 'Festa')
    await userEvent.upload(screen.getByTestId('template-input'), file('errado.png'))
    expect(await screen.findByText('O arquivo tem 1200 × 1800 px. O template precisa ter 1844 × 1240 px.')).toBeInTheDocument()
    expect(api.template.import).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'errado.png' }))
    expect(start()).toBeDisabled()
  })

  it('keeps Iniciar evento enabled and preserves the loaded valid template when a subsequent import has the wrong size', async () => {
    const { api } = stubBridge({
      display: { getState: () => Promise.resolve(PORTRAIT) },
      template: {
        getAll: () => Promise.resolve(WITH_TEMPLATE),
        import: () => Promise.resolve({ ok: false as const, reason: 'size' as const, width: 800, height: 600 }),
      },
      event: { start: () => Promise.resolve({ ok: true as const, session: eventState() }) },
    })
    render(<CreateEventForm />)
    await screen.findByAltText('Template')
    await userEvent.type(screen.getByLabelText('Nome do evento'), 'Festa')
    expect(start()).toBeEnabled()

    await userEvent.upload(screen.getByTestId('template-input'), file('pequeno.png'))
    expect(await screen.findByRole('alert')).toHaveTextContent('O arquivo tem 800 × 600 px. O template precisa ter 1844 × 1240 px.')
    expect(screen.getByAltText('Template')).toBeInTheDocument()
    expect(start()).toBeEnabled()

    await userEvent.click(start())
    expect(api.event.start).toHaveBeenCalledWith({ name: 'Festa' })
  })

  it('keeps Iniciar evento enabled when a corrupt file fails to import while a valid template is loaded', async () => {
    stubBridge({
      display: { getState: () => Promise.resolve(PORTRAIT) },
      template: {
        getAll: () => Promise.resolve(WITH_TEMPLATE),
        import: () => Promise.reject(new Error('corrupt')),
      },
    })
    render(<CreateEventForm />)
    await screen.findByAltText('Template')
    await userEvent.type(screen.getByLabelText('Nome do evento'), 'Festa')

    await userEvent.upload(screen.getByTestId('template-input'), file('corrompido.png'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByAltText('Template')).toBeInTheDocument()
    expect(start()).toBeEnabled()
  })

  it('opens the slot editor right after a template is accepted, and from its button', async () => {
    stubBridge({
      template: { import: () => Promise.resolve({ ok: true as const, template: info('Novo.png') }) },
    })
    const onEditLayout = vi.fn()
    render(<CreateEventForm onEditLayout={onEditLayout} />)
    await screen.findByTestId('template-default')
    expect(screen.queryByRole('radio', { name: /1 tira/ })).not.toBeInTheDocument()
    await userEvent.upload(screen.getByTestId('template-input'), file('Novo.png'))
    await waitFor(() => expect(onEditLayout).toHaveBeenCalledTimes(1))

    await userEvent.click(screen.getByRole('button', { name: 'Editar posições das fotos' }))
    expect(onEditLayout).toHaveBeenCalledTimes(2)
  })

  it('does not open the editor for a rejected template', async () => {
    stubBridge({ template: { import: () => Promise.resolve({ ok: false as const, reason: 'format' as const }) } })
    const onEditLayout = vi.fn()
    render(<CreateEventForm onEditLayout={onEditLayout} />)
    await screen.findByTestId('template-default')
    await userEvent.upload(screen.getByTestId('template-input'), file('errado.png'))
    expect(await screen.findByText('Use um arquivo PNG ou JPG.')).toBeInTheDocument()
    expect(onEditLayout).not.toHaveBeenCalled()
  })

  it('explains a missing TV and keeps Iniciar evento disabled', async () => {
    stubBridge({ template: { getAll: () => Promise.resolve(WITH_TEMPLATE) } })
    render(<CreateEventForm />)
    await userEvent.type(screen.getByLabelText('Nome do evento'), 'Festa')
    expect(await screen.findByText('TV não encontrada')).toBeInTheDocument()
    expect(start()).toBeDisabled()
  })

  it('never starts on a landscape TV and offers no override', async () => {
    stubBridge({ display: { getState: () => Promise.resolve(LANDSCAPE) }, template: { getAll: () => Promise.resolve(WITH_TEMPLATE) } })
    render(<CreateEventForm />)
    await userEvent.type(screen.getByLabelText('Nome do evento'), 'Festa')
    expect(await screen.findByText('A TV não está na vertical')).toBeInTheDocument()
    expect(start()).toBeDisabled()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('shows why main refused to start', async () => {
    stubBridge({
      display: { getState: () => Promise.resolve(PORTRAIT) },
      template: { getAll: () => Promise.resolve(WITH_TEMPLATE) },
      event: { start: () => Promise.resolve({ ok: false as const, reason: 'folder-failed' as const }) },
    })
    render(<CreateEventForm />)
    await screen.findByAltText('Template')
    await userEvent.type(screen.getByLabelText('Nome do evento'), 'Festa')
    await userEvent.click(start())
    expect(await screen.findByText('Não foi possível criar a pasta na Área de Trabalho.')).toBeInTheDocument()
  })

  it('imports an existing event without requiring a typed name', async () => {
    const bridge = stubBridge({
      display: { getState: () => Promise.resolve(PORTRAIT) },
      template: { getAll: () => Promise.resolve(WITH_TEMPLATE) },
      event: { import: () => Promise.resolve({ ok: false as const, reason: 'cancelled' as const }) },
    })
    render(<CreateEventForm />)
    await screen.findByAltText('Template')
    const importBtn = screen.getByRole('button', { name: 'Importar evento' })
    expect(importBtn).toBeEnabled()
    await userEvent.click(importBtn)
    expect(bridge.api.event.import).toHaveBeenCalledWith()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows a clear pt-BR error when an invalid folder is imported', async () => {
    stubBridge({
      display: { getState: () => Promise.resolve(PORTRAIT) },
      template: { getAll: () => Promise.resolve(WITH_TEMPLATE) },
      event: { import: () => Promise.resolve({ ok: false as const, reason: 'invalid-folder' as const }) },
    })
    render(<CreateEventForm />)
    await screen.findByAltText('Template')
    await userEvent.click(screen.getByRole('button', { name: 'Importar evento' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Esta pasta não é um evento do Foto Mágica. Escolha uma pasta que já tenha fotos do evento.',
    )
  })

  it('explains why Importar evento is disabled when the TV is missing or landscape', async () => {
    stubBridge({ display: { getState: () => Promise.resolve(LANDSCAPE) }, template: { getAll: () => Promise.resolve(WITH_TEMPLATE) } })
    render(<CreateEventForm />)
    await screen.findByAltText('Template')
    const importBtn = screen.getByRole('button', { name: 'Importar evento' })
    expect(importBtn).toBeDisabled()
    expect(screen.getByTestId('import-blocked')).toHaveTextContent('Conecte a TV na vertical para importar.')
    expect(importBtn).toHaveAccessibleDescription('Conecte a TV na vertical para importar.')
  })

  it('locks everything that would replace the open event or its layout, with the reason', async () => {
    const { api } = stubBridge({
      display: { getState: () => Promise.resolve(PORTRAIT) },
      template: { getAll: () => Promise.resolve(WITH_TEMPLATE) },
    })
    render(<CreateEventForm eventOpen onEditLayout={vi.fn()} />)
    expect(await screen.findByRole('button', { name: 'Editar posições das fotos' })).toBeDisabled()
    expect(screen.getByLabelText('Nome do evento')).toBeDisabled()
    expect(start()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Importar evento' })).toBeDisabled()
    expect(document.querySelector('input[type="file"]')).toBeDisabled()
    expect(screen.getByTestId('start-blocked')).toHaveTextContent('Há um evento em andamento')
    expect(screen.queryByTestId('import-blocked')).not.toBeInTheDocument()
    expect(api.event.start).not.toHaveBeenCalled()
  })
})
