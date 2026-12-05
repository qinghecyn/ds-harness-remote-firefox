/**
 * DS Harness Remote browser launcher background script.
 *
 * The extension reads the current Web authorization only for the exchange call,
 * replaces it with an isolated Browser device credential, and
 * then owns Host discovery only. Remote workspaces, sessions and transport live
 * in Remote Web. Opening a Host reuses the Web session already held by the browser.
 *
 * Firefox MV3 runs this file as an event page (`background.scripts`) instead of
 * a Chrome service worker, so it may be unloaded while idle and respawned on
 * demand. Listeners are therefore registered at the top level and every message
 * waits for `ready` before touching state.
 */
import { generateKeyPair } from './crypto.js'
import { emptyState, isRecord, type AppState } from './common.js'
import { ext, hasHostPermission } from './ext.js'
import { ServerApi, ServerRequestError } from './server-api.js'
import type { Credentials, DeviceIdentity } from './types.js'

const IDENTITY_KEY = 'dshRemote.identity.v1'
const CREDENTIALS_KEY = 'dshRemote.credentials.v1'
const DEFAULT_SERVER_URL = 'https://dsh.r2049.cn'
const MISSING_HOST_PERMISSION = 'Grant access to dsh.r2049.cn in the extension permissions, then try again.'
const EXPIRY_BUFFER_MS = 30_000

class SessionExpiredError extends Error {}

async function storageGet<T>(key: string): Promise<T | undefined> {
  const result = await ext.storage.local.get(key)
  return result[key] as T | undefined
}

async function storageSet(key: string, value: unknown): Promise<void> {
  await ext.storage.local.set({ [key]: value })
}

class Background {
  private state: AppState = { ...emptyState }
  private credentials?: Credentials
  private credentialsNeedSaving = false
  private ready?: Promise<void>
  private authorizationTask?: Promise<void>
  private refreshTask?: Promise<void>
  private signOutTask?: Promise<void>

  initialize(): Promise<void> {
    this.ready ??= this.restore().catch((error: unknown) => {
      this.ready = undefined
      throw error
    })
    return this.ready
  }

  private async restore(): Promise<void> {
    const [credentials, hostPermission] = await Promise.all([this.loadCredentials(), hasHostPermission()])
    this.credentials = credentials
    this.state = {
      ...emptyState,
      settings: { serverUrl: DEFAULT_SERVER_URL },
      authorized: credentials !== undefined,
      account: credentials?.account,
      hostPermission,
    }
  }

  snapshot(): AppState { return this.state }

  private broadcast(): void {
    this.state = { ...this.state }
    void ext.runtime.sendMessage({ type: 'state', state: this.state }).catch(() => undefined)
  }

  async command(action: string, payload: Record<string, unknown>): Promise<void> {
    switch (action) {
      case 'authorizeFromWeb':
        await this.authorizeFromWeb()
        return
      case 'signOut':
        await this.signOut()
        return
      case 'refresh':
        await this.refresh()
        return
      case 'openHost':
        if (typeof payload.deviceId !== 'string' || !payload.deviceId) throw new Error('Choose a device to open.')
        await this.openHost(payload.deviceId)
        return
      case 'syncPermissions':
        await this.syncPermissions()
        return
      default:
        throw new Error('This launcher action is not supported.')
    }
  }

  /**
   * The user can withhold or revoke Firefox site access at any time.
   */
  private async ensureHostPermission(): Promise<void> {
    await this.syncPermissions()
    if (!this.state.hostPermission) throw new Error(MISSING_HOST_PERMISSION)
  }

  private async syncPermissions(): Promise<void> {
    const granted = await hasHostPermission()
    if (granted !== this.state.hostPermission) {
      this.state.hostPermission = granted
      this.broadcast()
    }
  }

  private async authorizeFromWeb(): Promise<void> {
    if (this.state.signingOut) throw new Error('Sign-out is in progress.')
    if (this.authorizationTask !== undefined) return this.authorizationTask
    if (this.credentials !== undefined) return
    const task = this.runWebAuthorization()
    this.authorizationTask = task
    this.state.authorizationBusy = true
    this.state.authorizationError = undefined
    this.state.sessionExpired = false
    this.broadcast()
    try {
      await task
    } catch (error) {
      this.state.authorizationError = errorMessage(error)
      throw error
    } finally {
      if (this.authorizationTask === task) this.authorizationTask = undefined
      this.state.authorizationBusy = false
      this.broadcast()
    }
  }

  private async runWebAuthorization(): Promise<void> {
    await this.ensureHostPermission()
    const webToken = await readWebAccountToken(DEFAULT_SERVER_URL)
    const identity = await this.loadIdentity()
    const credentials = await new ServerApi(DEFAULT_SERVER_URL, webToken)
      .exchangeBrowserAuthorization(identity, ext.runtime.getManifest().version)
    try {
      await storageSet(CREDENTIALS_KEY, JSON.stringify(credentials))
    } catch (error) {
      await new ServerApi(credentials.serverUrl, credentials.accessToken).removeSelf().catch(() => undefined)
      throw error
    }
    this.credentials = credentials
    this.state = {
      ...this.state,
      settings: { serverUrl: DEFAULT_SERVER_URL },
      authorized: true,
      account: credentials.account,
      authorizationError: undefined,
      notice: undefined,
    }
    await this.refresh().catch(() => undefined)
  }

  private async signOut(): Promise<void> {
    if (this.signOutTask !== undefined) return this.signOutTask
    this.state.signingOut = true
    this.state.notice = undefined
    this.signOutTask = this.runSignOut().catch((error: unknown) => {
      this.state.notice = errorMessage(error)
      throw error
    }).finally(() => {
      this.signOutTask = undefined
      this.state.signingOut = false
      this.broadcast()
    })
    this.broadcast()
    return this.signOutTask
  }

  private async runSignOut(): Promise<void> {
    await this.authorizationTask?.catch(() => undefined)
    await this.refreshTask?.catch(() => undefined)
    const credentials = this.credentials
    await ext.storage.local.remove([CREDENTIALS_KEY, IDENTITY_KEY])
    this.credentials = undefined
    this.credentialsNeedSaving = false
    this.state = {
      ...emptyState,
      settings: this.state.settings,
      hostPermission: this.state.hostPermission,
      signingOut: true,
    }
    this.broadcast()
    if (credentials !== undefined && await hasHostPermission()) {
      await this.revokeDevice(credentials).catch(() => undefined)
    }
  }

  private async refresh(): Promise<void> {
    if (this.refreshTask !== undefined) return this.refreshTask
    if (this.state.signingOut || this.credentials === undefined) return
    this.state.refreshing = true
    this.state.notice = undefined
    this.refreshTask = this.runRefresh(this.credentials).catch((error: unknown) => this.handleRefreshError(error)).finally(() => {
      this.refreshTask = undefined
      this.state.refreshing = false
      this.broadcast()
    })
    this.broadcast()
    return this.refreshTask
  }

  private async runRefresh(credentials: Credentials): Promise<void> {
    await this.ensureHostPermission()
    if (this.state.signingOut) return
    if (this.credentialsNeedSaving) await this.saveCredentials(credentials)
    const needsRotation = credentials.accessTokenExpiresAt <= Date.now() + EXPIRY_BUFFER_MS
    if (needsRotation) credentials = await this.rotateCredentials(credentials)
    if (this.state.signingOut) return

    let hosts
    try {
      hosts = await new ServerApi(credentials.serverUrl, credentials.accessToken).hosts()
    } catch (error) {
      if (needsRotation || this.state.signingOut || !(error instanceof ServerRequestError) || error.status !== 401) throw error
      credentials = await this.rotateCredentials(credentials)
      if (this.state.signingOut) return
      hosts = await new ServerApi(credentials.serverUrl, credentials.accessToken).hosts()
    }
    if (!this.state.signingOut) {
      this.state.hosts = hosts
      this.state.hostsLoaded = true
    }
  }

  private async handleRefreshError(error: unknown): Promise<void> {
    if (this.state.signingOut) throw error
    if (!(error instanceof SessionExpiredError)) {
      this.state.notice = errorMessage(error)
      throw error
    }
    await ext.storage.local.remove(CREDENTIALS_KEY).catch((storageError: unknown) => {
      this.state.notice = errorMessage(storageError)
      throw storageError
    })
    this.credentials = undefined
    this.credentialsNeedSaving = false
    this.state = {
      ...emptyState,
      settings: this.state.settings,
      hostPermission: this.state.hostPermission,
      signingOut: this.state.signingOut,
      sessionExpired: true,
    }
  }

  private async rotateCredentials(credentials: Credentials): Promise<Credentials> {
    if (credentials.refreshTokenExpiresAt <= Date.now()) throw new SessionExpiredError()
    const { serverUrl, deviceId, refreshToken, account } = credentials
    const rotated = await new ServerApi(serverUrl).refresh(deviceId, refreshToken, account).catch((error: unknown) => {
      if (error instanceof ServerRequestError && error.status === 401) throw new SessionExpiredError()
      throw error
    })
    this.credentials = rotated
    this.credentialsNeedSaving = true
    await this.saveCredentials(rotated)
    return rotated
  }

  private async saveCredentials(credentials: Credentials): Promise<void> {
    await storageSet(CREDENTIALS_KEY, JSON.stringify(credentials))
    this.credentialsNeedSaving = false
  }

  private async openHost(deviceId: string): Promise<void> {
    if (this.credentials === undefined || this.state.signingOut) throw new Error('Authorize this launcher first.')
    if (this.state.openingHostId !== undefined) throw new Error('A device is already being opened.')
    const clientId = this.credentials.deviceId
    this.state.openingHostId = deviceId
    this.state.notice = undefined
    this.broadcast()
    try {
      await this.refresh()
      const credentials = this.credentials
      if (this.state.signingOut || credentials?.deviceId !== clientId) throw new Error('Authorize this launcher first.')
      const host = this.state.hosts.find(item => item.deviceId === deviceId)
      if (host === undefined) throw new Error('This Host is no longer available.')
      if (host.online === null) throw new Error('Could not check if this device is online. Try refreshing.')
      if (!host.online) throw new Error(`${host.name} is offline.`)
      const launchUrl = new URL(`/app/remote/${encodeURIComponent(host.deviceId)}`, credentials.serverUrl).toString()
      await ext.tabs.create({ url: launchUrl })
    } catch (error) {
      if (this.state.authorized && !this.state.signingOut) this.state.notice = errorMessage(error)
      throw error
    } finally {
      if (this.state.openingHostId === deviceId) this.state.openingHostId = undefined
      this.broadcast()
    }
  }

  private async loadIdentity(): Promise<DeviceIdentity> {
    const stored = await storageGet<string>(IDENTITY_KEY)
    if (stored !== undefined) {
      try {
        const parsed = JSON.parse(stored) as DeviceIdentity
        if (parsed.platform === 'browser' && typeof parsed.deviceId === 'string' && typeof parsed.publicKey === 'string') return parsed
      } catch {
        // Replace malformed local state with a fresh launcher identity.
      }
    }
    const { publicKey } = generateKeyPair()
    const identity: DeviceIdentity = {
      deviceId: crypto.randomUUID(),
      name: `${browserName()} on ${navigator.platform || 'unknown'}`,
      platform: 'browser',
      publicKey,
    }
    await storageSet(IDENTITY_KEY, JSON.stringify(identity))
    return identity
  }

  private async loadCredentials(): Promise<Credentials | undefined> {
    const stored = await storageGet<string>(CREDENTIALS_KEY)
    if (stored === undefined) return undefined
    try {
      const parsed = JSON.parse(stored) as Credentials
      return parsed.serverUrl === DEFAULT_SERVER_URL
        && typeof parsed.deviceId === 'string'
        && typeof parsed.account === 'string'
        && typeof parsed.accessToken === 'string'
        && typeof parsed.refreshToken === 'string'
        ? parsed
        : undefined
    } catch {
      return undefined
    }
  }

  private async revokeDevice(credentials: Credentials): Promise<void> {
    let accessToken = credentials.accessToken
    if (credentials.accessTokenExpiresAt <= Date.now() + EXPIRY_BUFFER_MS) {
      const refreshed = await new ServerApi(credentials.serverUrl).refresh(credentials.deviceId, credentials.refreshToken, credentials.account)
      accessToken = refreshed.accessToken
    }
    await new ServerApi(credentials.serverUrl, accessToken).removeSelf()
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim() ? error.message : 'Something went wrong.'
}

function browserName(): string {
  const agent = navigator.userAgent
  if (/firefox|fxios/i.test(agent)) return 'Firefox'
  if (/edg\//i.test(agent)) return 'Edge'
  if (/chrome|chromium|crios/i.test(agent)) return 'Chrome'
  return 'Browser'
}

async function readWebAccountToken(serverUrl: string): Promise<string> {
  const origin = new URL(serverUrl).origin
  const tabs = await ext.tabs.query({ url: `${origin}/*` })
  tabs.sort((left, right) => Number(right.active) - Number(left.active))
  let signInTab: number | undefined
  for (const tab of tabs) {
    if (tab.id === undefined) continue
    // Recheck the origin in case the tab navigated since the query.
    const results = await ext.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: (expectedOrigin: string) => window.location.origin === expectedOrigin
        ? window.localStorage.getItem('dsh.remote.accountToken')
        : undefined,
      args: [origin],
    }).catch(() => undefined)
    const token = results?.[0]?.result
    if (typeof token === 'string' && token.length > 0) return token
    if (token === null) signInTab ??= tab.id
  }
  const focusedTab = signInTab === undefined ? undefined : await ext.tabs.update(signInTab, { active: true }).catch(() => undefined)
  if (focusedTab === undefined) await ext.tabs.create({ url: new URL('/app/remote', origin).toString() })
  throw new Error('Sign in to Remote Web, then authorize again.')
}

const background = new Background()

ext.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!isRecord(message) || (message.type !== 'getState' && message.type !== 'command')) return false
  void background.initialize().then(async () => {
    if (message.type === 'getState') return { state: background.snapshot() }
    if (typeof message.action !== 'string') throw new Error('This launcher action is not supported.')
    await background.command(message.action, isRecord(message.payload) ? message.payload : {})
    return { ok: true }
  }).then(sendResponse)
    .catch(error => sendResponse({ ok: false, error: errorMessage(error) }))
  return true
})
