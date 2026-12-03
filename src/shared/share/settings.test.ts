import { describe, expect, it } from 'vitest'
import { defaultShareSettings, hasInvalidWpaPassword, shareSettingsSchema, type ShareSettings } from './settings'

const settings = (wifi: Partial<ShareSettings['wifi']>, enabled = true): ShareSettings => ({
  ...defaultShareSettings(),
  enabled,
  wifi: { ssid: 'evento', password: 'senha-de-teste', security: 'WPA', hidden: false, ...wifi },
})

describe('WPA password length (DESIGN §17)', () => {
  it('needs 8 to 63 printable ASCII characters for a named WPA network', () => {
    for (const password of ['', '123', '1234567', 'x'.repeat(64), '😀😀😀😀', 'senhaçãoé', 'tab	here1']) expect(hasInvalidWpaPassword(settings({ password })), password).toBe(true)
    for (const password of ['12345678', 'x'.repeat(63)]) expect(hasInvalidWpaPassword(settings({ password })), password).toBe(false)
  })

  it('leaves other securities, a network with no name and a feature turned off alone', () => {
    expect(hasInvalidWpaPassword(settings({ password: '', security: 'nopass' }))).toBe(false)
    expect(hasInvalidWpaPassword(settings({ password: '12345', security: 'WEP' }))).toBe(false)
    expect(hasInvalidWpaPassword(settings({ password: '', ssid: '' }))).toBe(false)
    expect(hasInvalidWpaPassword(settings({ password: '123' }, false))).toBe(false)
  })

  it('still reads an older saved config with a short password', () => {
    expect(shareSettingsSchema.safeParse(settings({ password: '123' })).success).toBe(true)
  })
})
