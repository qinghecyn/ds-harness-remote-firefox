import type { RemoteHost } from './types.js'

/** Full serializable launcher state shared between the event page and popup. */
export interface AppSettings { serverUrl: string }
export interface AppState {
  settings?: AppSettings
  authorized: boolean
  account?: string
  hosts: RemoteHost[]
  hostsLoaded: boolean
  refreshing: boolean
  openingHostId?: string
  notice?: string
  authorizationBusy: boolean
  authorizationError?: string
  signingOut: boolean
  sessionExpired: boolean
  /** Firefox MV3 host permission state; `false` means the user has not granted it yet. */
  hostPermission?: boolean
}

export const emptyState: AppState = {
  authorized: false,
  hosts: [],
  hostsLoaded: false,
  refreshing: false,
  authorizationBusy: false,
  signingOut: false,
  sessionExpired: false,
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function relativeTime(value: number): string {
  const elapsed = Math.max(0, Date.now() - value)
  if (elapsed < 60_000) return 'now'
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`
  return `${Math.floor(elapsed / 86_400_000)}d ago`
}
