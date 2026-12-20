// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAttractIdle } from '../hooks/useAttractIdle'
import { useAttractIdleSetting } from '../hooks/useAttractIdleSetting'
import { AttractSettingsRow } from './AttractSettingsRow'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.useRealTimers()
})

describe('attract idle setting', () => {
  it('defaults to 10 minutes, offers the four times and keeps the pick', () => {
    const setting = renderHook(() => useAttractIdleSetting())
    render(<AttractSettingsRow />)
    const select = screen.getByLabelText<HTMLSelectElement>('Tela de descanso')
    expect(Array.from(select.options, (option) => option.text)).toEqual(['10 minutos', '15 minutos', '25 minutos', 'Ilimitado'])
    expect(select.value).toBe('600000')

    fireEvent.change(select, { target: { value: 'null' } })
    expect(select.value).toBe('null')
    expect(setting.result.current[0]).toBeNull()
  })

  it('never shows the attract screen when unlimited', () => {
    vi.useFakeTimers()
    const idle = renderHook(() => useAttractIdle(true, null))
    act(() => vi.advanceTimersByTime(3_600_000))
    expect(idle.result.current.showing).toBe(false)
  })
})
