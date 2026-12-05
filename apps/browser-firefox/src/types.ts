export interface DeviceIdentity {
  deviceId: string
  name: string
  platform: 'browser'
  publicKey: string
}

export interface Credentials {
  serverUrl: string
  deviceId: string
  account: string
  accessToken: string
  accessTokenExpiresAt: number
  refreshToken: string
  refreshTokenExpiresAt: number
}

export interface RemoteHost {
  deviceId: string
  name: string
  platform: string
  /** Null when live presence could not be checked. */
  online: boolean | null
  lastSeenAt?: number
  harnessVersion?: string
}
