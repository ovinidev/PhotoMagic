import { describe, expect, it } from 'vitest'
import { WINDOWS_HOTSPOT_IP, hasAddress } from './lanIp'

describe('hasAddress', () => {
  it('finds the hotspot address on any interface, and nothing else counts', () => {
    expect(hasAddress({ Ethernet: [{ address: '10.0.0.5', family: 'IPv4', internal: false }], 'Local Area Connection* 10': [{ address: WINDOWS_HOTSPOT_IP, family: 'IPv4', internal: false }] }, WINDOWS_HOTSPOT_IP)).toBe(true)
    expect(hasAddress({ 'Wi-Fi': [{ address: '192.168.0.23', family: 'IPv4', internal: false }], empty: undefined }, WINDOWS_HOTSPOT_IP)).toBe(false)
    expect(hasAddress({}, WINDOWS_HOTSPOT_IP)).toBe(false)
  })
})
