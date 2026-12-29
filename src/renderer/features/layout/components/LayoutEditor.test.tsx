import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TWO_STRIPS_SEED } from '@shared/layout'
import { stubBridge } from '@renderer/test/bridge'
import { LayoutEditor } from './LayoutEditor'

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:template')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})

// jsdom lays nothing out: the sheet's rect is 0 wide, so the canvas reads client pixels as sheet pixels.
const pointer = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', element: Element, x: number, y: number, extra: object = {}) =>
  fireEvent[type](element, { pointerId: 1, button: 0, clientX: x, clientY: y, ...extra })

const percent = (value: string) => Number.parseFloat(value)
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement

/** 2 tiras with the bottom cards lying (Angle 0), for gestures whose numbers assume an unturned card. */
const LYING_BOTTOM = TWO_STRIPS_SEED.map((slot) => (slot.id.startsWith('bottom-') ? { ...slot, angle: 0 } : slot))

async function open(layout = [...TWO_STRIPS_SEED]) {
  const bridge = stubBridge({ layout: { get: () => Promise.resolve(layout) } })
  render(<LayoutEditor onClose={() => {}} />)
  await screen.findByTestId('layout-sheet')
  return bridge
}

describe('LayoutEditor (RF03)', () => {
  it('shows the five 2-strip cards with their photo numbers and the table of numbers', async () => {
    await open()
    const cards = screen.getAllByRole('button', { name: /^(Cima|Baixo) \d, foto \d$/ })
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      'Cima 1, foto 1',
      'Cima 2, foto 2',
      'Cima 3, foto 3',
      'Baixo 1, foto 1',
      'Baixo 2, foto 2',
    ])
    expect(field('Esquerda de Baixo 2').value).toBe('708')
    expect(field('Ângulo de Cima 3').value).toBe('270')
    expect(screen.getByTestId('cut-line')).toHaveTextContent('Linha de corte')
    // A solid light stroke with a dark outline, readable on any template; never a dashed border.
    expect(screen.getByTestId('cut-line-stroke')).toHaveClass('border-t-2', 'border-white', 'bg-white', 'shadow-[0_0_0_1px_rgb(0_0_0/0.8)]')
    expect(screen.getByTestId('cut-line').innerHTML).not.toContain('dashed')
  })

  it('shows the printed size of each fixed box in cm, live while a number is typed', async () => {
    await open()
    expect(screen.getByRole('columnheader', { name: 'Foto (cm)' })).toBeInTheDocument()
    expect(screen.getByTestId('printed-size-top-1')).toHaveTextContent('3,0 × 4,5')
    expect(screen.getByTestId('printed-size-bottom-1')).toHaveTextContent('5,1 × 3,4')

    const width = field('Largura de Quadro cinza Baixo 1')
    fireEvent.focus(width)
    fireEvent.change(width, { target: { value: '300' } })
    expect(screen.getByTestId('printed-size-bottom-1')).toHaveTextContent('2,5 × 3,4')
    fireEvent.keyDown(width, { key: 'Escape' })
    expect(screen.getByTestId('printed-size-bottom-1')).toHaveTextContent('5,1 × 3,4')
  })

  it('updates Left and Top during the drag, and saves once on release', async () => {
    const { api } = await open()
    const card = screen.getByTestId('slot-card-bottom-1')
    const sheet = screen.getByTestId('layout-sheet')
    pointer('pointerDown', card, 300, 800)
    pointer('pointerMove', sheet, 340, 780)
    // Left 92, Top 693: clear of every snap target.
    pointer('pointerMove', sheet, 330, 760)
    expect(field('Esquerda de Baixo 1').value).toBe('92')
    expect(field('Topo de Baixo 1').value).toBe('693')
    expect(percent(card.style.left)).toBeCloseTo((92 / 1844) * 100, 3)
    expect(api.layout.save).not.toHaveBeenCalled()

    pointer('pointerUp', sheet, 330, 760)
    await waitFor(() => expect(api.layout.save).toHaveBeenCalledTimes(1))
    const saved = api.layout.save.mock.calls[0]![0]
    expect(saved.slots.find((slot) => slot.id === 'bottom-1')).toMatchObject({ left: 92, top: 693 })
    expect(saved.slots.find((slot) => slot.id === 'top-1')).toEqual(TWO_STRIPS_SEED[0])
  })

  it('snaps to the sheet edge at 6 px, and not with Alt held', async () => {
    await open(LYING_BOTTOM)
    const card = screen.getByTestId('slot-card-bottom-1')
    const sheet = screen.getByTestId('layout-sheet')
    pointer('pointerDown', card, 300, 800)
    pointer('pointerMove', sheet, 300 - 56, 800) // Left 6
    expect(field('Esquerda de Baixo 1').value).toBe('0')
    pointer('pointerMove', sheet, 300 - 56, 800, { altKey: true })
    expect(field('Esquerda de Baixo 1').value).toBe('6')
    pointer('pointerUp', sheet, 300 - 56, 800, { altKey: true })
  })

  it('rotates from the rotation handle with the angle live in the panel', async () => {
    await open()
    await userEvent.click(screen.getByTestId('slot-card-bottom-1'))
    const sheet = screen.getByTestId('layout-sheet')
    // Center of Baixo 1: 363, 934. A pointer to its left points the handle at 90°.
    pointer('pointerDown', screen.getByTestId('handle-rotate'), 363, 1180)
    pointer('pointerMove', sheet, 100, 939)
    expect(field('Ângulo de Baixo 1').value).toBe('90')
    pointer('pointerUp', sheet, 100, 939)
  })

  it('resizes from a handle with Width and Height live', async () => {
    await open(LYING_BOTTOM)
    await userEvent.click(screen.getByTestId('slot-card-bottom-1'))
    const sheet = screen.getByTestId('layout-sheet')
    pointer('pointerDown', screen.getByTestId('handle-se'), 664, 1135)
    pointer('pointerMove', sheet, 644, 1105)
    expect(field('Largura de Baixo 1').value).toBe('582')
    expect(field('Altura de Baixo 1').value).toBe('372')
    pointer('pointerUp', sheet, 644, 1105)
  })

  it('moves the card when a number is typed, and saves on Enter', async () => {
    const { api } = await open()
    const left = field('Esquerda de Baixo 1')
    await userEvent.clear(left)
    await userEvent.type(left, '90')
    expect(percent(screen.getByTestId('slot-card-bottom-1').style.left)).toBeCloseTo((90 / 1844) * 100, 3)
    expect(api.layout.save).not.toHaveBeenCalled()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(api.layout.save).toHaveBeenCalledTimes(1))
    expect(api.layout.save.mock.calls[0]![0].slots.find((slot) => slot.id === 'bottom-1')?.left).toBe(90)
  })

  it('pairs each card with its box, counts shared images once and restores from either table', async () => {
    const { api } = await open()
    const toggle = (name: string) => screen.getByRole('button', { name })
    await userEvent.click(toggle('Ocultar Cima 2'))
    expect(screen.queryByTestId('slot-card-top-2')).toBeNull()
    expect(screen.queryByTestId('fixed-box-top-2')).toBeNull()
    expect(screen.getByText(/3 fotos por rodada/)).toBeVisible()
    expect(field('Imagem de Cima 2')).toBeDisabled()
    await userEvent.click(toggle('Ocultar Quadro cinza Baixo 2'))
    expect(screen.getByText(/2 fotos por rodada/)).toBeVisible()
    expect(toggle('Ocultar Cima 3')).toBeEnabled()
    await userEvent.click(toggle('Ocultar Cima 1'))
    await userEvent.click(toggle('Ocultar Quadro cinza Baixo 1'))
    expect(screen.getByText(/1 foto por rodada/)).toBeVisible()
    expect(toggle('Ocultar Cima 3')).toBeDisabled()
    expect(toggle('Ocultar Quadro cinza Cima 3')).toBeDisabled()
    expect(within(field('Imagem de Cima 3')).getByText('Nenhuma')).toBeDisabled()
    await waitFor(() => expect(api.layout.save.mock.calls.at(-1)?.[0].slots.filter((slot) => slot.hidden).map((slot) => slot.photo)).toEqual([1, 2, 1, 2]))
    await userEvent.click(toggle('Mostrar Quadro cinza Cima 2'))
    expect(screen.getByTestId('fixed-box-top-2')).toBeVisible()
    expect(screen.getByTestId('slot-card-top-2')).toHaveAttribute('data-photo', '2')
    await userEvent.click(toggle('Desfazer'))
    expect(screen.queryByTestId('fixed-box-top-2')).toBeNull()
    await userEvent.click(toggle('Mostrar Baixo 2'))
    expect(screen.getByText(/2 fotos por rodada/)).toBeVisible()
    await userEvent.click(toggle('Mostrar Cima 1'))
    expect(screen.getByText(/3 fotos por rodada/)).toBeVisible()
  })

  it('assigns a photo or Nenhuma from the Image column', async () => {
    const { api } = await open()
    await userEvent.selectOptions(screen.getByLabelText('Imagem de Cima 3'), 'Nenhuma')
    expect(screen.getByRole('button', { name: 'Cima 3, sem foto' })).toBeInTheDocument()
    await waitFor(() => expect(api.layout.save).toHaveBeenCalled())
    expect(api.layout.save.mock.calls.at(-1)![0].slots.find((slot) => slot.id === 'top-3')?.photo).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Imagem de Cima 3'), '1')
    expect(screen.getByRole('button', { name: 'Cima 3, foto 1' })).toBeInTheDocument()
  })

  it('undoes, redoes and resets to the seed, saving each step', async () => {
    const { api } = await open()
    const left = field('Esquerda de Baixo 1')
    await userEvent.clear(left)
    await userEvent.type(left, '90{Enter}')
    await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(field('Esquerda de Baixo 1').value).toBe('62')
    await userEvent.click(screen.getByRole('button', { name: 'Refazer' }))
    expect(field('Esquerda de Baixo 1').value).toBe('90')
    await userEvent.click(screen.getByRole('button', { name: 'Restaurar padrão' }))
    expect(field('Esquerda de Baixo 1').value).toBe('62')
    await waitFor(() => expect(api.layout.save).toHaveBeenCalledTimes(4))
  })

  it('warns when a slot crosses the cut line', async () => {
    await open()
    expect(screen.queryByTestId('cut-warning')).not.toBeInTheDocument()
    const top = field('Topo de Baixo 1')
    await userEvent.clear(top)
    await userEvent.type(top, '600{Enter}')
    expect(await screen.findByTestId('cut-warning')).toHaveTextContent('Baixo 1 cruza a linha de corte (y = 620).')
  })

  it('waits for the latest save on close and keeps failed edits available for retry', async () => {
    const { api } = stubBridge()
    let finish!: () => void
    api.layout.save.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve({ ok: false, reason: 'failed' })
    }))
    const close = vi.fn()
    render(<LayoutEditor onClose={close} />)
    const left = await screen.findByLabelText('Esquerda de Baixo 1')
    await userEvent.clear(left)
    await userEvent.type(left, '90')
    await userEvent.click(screen.getByRole('button', { name: 'Concluir' }))
    expect(close).not.toHaveBeenCalled()
    finish()
    await userEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }))
    expect(api.layout.save).toHaveBeenCalledTimes(2)
    expect(api.layout.saveBoxes).not.toHaveBeenCalled()
    expect(api.layout.save.mock.calls[1]?.[0].slots).toEqual(api.layout.save.mock.calls[0]?.[0].slots)
    expect(close).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
  })

  it('reports a save refused because an event is open', async () => {
    stubBridge({ layout: { save: () => Promise.resolve({ ok: false, reason: 'event-open' }) } })
    render(<LayoutEditor onClose={() => {}} />)
    const left = (await screen.findByLabelText('Esquerda de Baixo 1')) as HTMLInputElement
    await userEvent.clear(left)
    await userEvent.type(left, '90{Enter}')
    expect(await screen.findByText('Encerre o evento para mudar as posições.')).toBeInTheDocument()
  })

  it('shows loading, then an error when the layouts cannot be read', async () => {
    stubBridge({ layout: { get: () => Promise.reject(new Error('ipc down')) } })
    render(<LayoutEditor onClose={() => {}} />)
    expect(screen.getByText('Carregando posições…')).toBeInTheDocument()
    expect(await screen.findByText('Não foi possível ler as posições salvas.')).toBeInTheDocument()
  })

  it('keeps every card number upright, whatever the card angle (client, 2026-11-28)', async () => {
    await open()
    expect(screen.getByTestId('slot-number-top-1').style.transform).toBe('rotate(-270deg)')
    expect(screen.getByTestId('slot-number-bottom-1').style.transform).toBe('rotate(-270deg)')
    await userEvent.click(screen.getByTestId('slot-card-bottom-1'))
    const sheet = screen.getByTestId('layout-sheet')
    pointer('pointerDown', screen.getByTestId('handle-rotate'), 363, 1180)
    pointer('pointerMove', sheet, 100, 939)
    // Live, during the gesture: the card turns by 90°, its number turns back.
    expect(screen.getByTestId('slot-number-bottom-1').style.transform).toBe('rotate(-90deg)')
    pointer('pointerUp', sheet, 100, 939)
  })

  it('lists the fixed gray boxes in their own table and saves a moved box with boxes:save only (DESIGN §6)', async () => {
    const { api } = await open()
    expect(within(screen.getByTestId('box-table')).getAllByRole('row')).toHaveLength(6)
    const left = field('Esquerda de Quadro cinza Baixo 2')
    expect(left.value).toBe('708')
    await userEvent.clear(left)
    await userEvent.type(left, '750{Enter}')
    expect(percent(screen.getByTestId('fixed-box-bottom-2').style.left)).toBeCloseTo((750 / 1844) * 100, 3)
    await waitFor(() => expect(api.layout.saveBoxes).toHaveBeenCalledTimes(1))
    const saved = api.layout.saveBoxes.mock.calls[0]![0]
    expect(saved.boxes).toHaveLength(5)
    expect(saved.boxes.find((box) => box.id === 'bottom-2')?.rect).toEqual({ left: 750, top: 733, width: 602, height: 402 })
    expect(api.layout.save).not.toHaveBeenCalled()
  })

  it('drags a gray box on the sheet once Quadros cinza is picked, the cards letting the pointer through', async () => {
    const { api } = await open()
    await userEvent.click(screen.getByRole('radio', { name: 'Quadros cinza' }))
    expect(screen.getByTestId('slot-card-bottom-1').className).toContain('pointer-events-none')
    const sheet = screen.getByTestId('layout-sheet')
    pointer('pointerDown', screen.getByTestId('fixed-box-bottom-1'), 300, 800)
    pointer('pointerMove', sheet, 330, 760)
    pointer('pointerUp', sheet, 330, 760)
    await waitFor(() => expect(api.layout.saveBoxes).toHaveBeenCalledTimes(1))
    expect(api.layout.saveBoxes.mock.calls[0]![0].boxes.find((box) => box.id === 'bottom-1')?.rect).toMatchObject({ left: 92, top: 693 })
  })

  it('undoes a box move and Restaurar padrão puts the boxes back on the defaults', async () => {
    const { api } = await open()
    const top = field('Topo de Quadro cinza Cima 1')
    await userEvent.clear(top)
    await userEvent.type(top, '80{Enter}')
    await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(field('Topo de Quadro cinza Cima 1').value).toBe('44')
    await userEvent.click(screen.getByRole('button', { name: 'Refazer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Restaurar padrão' }))
    expect(field('Topo de Quadro cinza Cima 1').value).toBe('44')
    await waitFor(() => expect(api.layout.saveBoxes).toHaveBeenCalledTimes(4))
  })

  it('changes the photos rounded corners from the Radius of a gray box, live, and saves it (client, 2026-11-28)', async () => {
    const { api } = await open()
    const radius = field('Raio de Quadro cinza Cima 1')
    expect(radius.value).toBe('30')
    await userEvent.clear(radius)
    await userEvent.type(radius, '80')
    expect(percent(screen.getByTestId('fixed-box-top-1').style.borderRadius)).toBeCloseTo((80 / 1844) * 100, 3)
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(api.layout.saveBoxes).toHaveBeenCalledTimes(1))
    expect(api.layout.saveBoxes.mock.calls[0]![0].boxes.find((box) => box.id === 'top-1')?.radius).toBe(80)
    await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(field('Raio de Quadro cinza Cima 1').value).toBe('30')
  })

  it('brings a radius past half the box side down to that half, the corner the print gets', async () => {
    await open()
    const radius = field('Raio de Quadro cinza Baixo 1')
    await userEvent.clear(radius)
    await userEvent.type(radius, '500{Enter}')
    // Baixo 1's box is 602 × 402: half the shorter side is 201.
    expect(field('Raio de Quadro cinza Baixo 1').value).toBe('201')
  })

  it('draws pink alignment guides while dragging onto a shared edge, and clears them on release', async () => {
    await open()
    await userEvent.click(screen.getByRole('radio', { name: 'Quadros cinza' }))
    const sheet = screen.getByTestId('layout-sheet')
    const guides = screen.getByTestId('alignment-guides')
    // Cima 1's box (top 44) dragged by 0 vertically keeps its top on Cima 2's top: a horizontal guide.
    pointer('pointerDown', screen.getByTestId('fixed-box-top-1'), 300, 300)
    pointer('pointerMove', sheet, 330, 300)
    expect(guides.querySelectorAll('[data-guide="y"]').length).toBeGreaterThan(0)
    pointer('pointerUp', sheet, 330, 300)
    expect(guides.children).toHaveLength(0)
  })

  it('shows the gray boxes light and solid while they are being edited', async () => {
    await open()
    expect(screen.getByTestId('fixed-box-top-2').style.backgroundColor).toBe('rgba(120, 113, 108, 0.28)')
    await userEvent.click(screen.getByRole('radio', { name: 'Quadros cinza' }))
    expect(screen.getByTestId('fixed-box-top-2').style.backgroundColor).toBe('rgba(214, 211, 209, 0.72)')
  })

  it('closes on Concluir and on Escape', async () => {
    stubBridge()
    const onClose = vi.fn()
    render(<LayoutEditor onClose={onClose} />)
    const dialog = await screen.findByRole('dialog', { name: 'Posições das fotos' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Concluir' }))
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
