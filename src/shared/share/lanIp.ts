/** One address as `os.networkInterfaces()` lists it; only the fields used here. */
export type InterfaceAddress = { address: string; family: string | number; internal: boolean }

/** The address Windows Mobile Hotspot gives the laptop on its own network. */
export const WINDOWS_HOTSPOT_IP = '192.168.137.1'

/** True when one of the laptop's interfaces has `address` (the hotspot's, or loopback for the E2E fake). */
export function hasAddress(interfaces: Record<string, readonly InterfaceAddress[] | undefined>, address: string): boolean {
  return Object.values(interfaces).some((list) => list?.some((entry) => entry.address === address))
}
