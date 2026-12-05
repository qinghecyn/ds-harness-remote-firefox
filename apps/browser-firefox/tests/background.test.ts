import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppState } from '../src/common.js'
import type { Credentials } from '../src/types.js'

const server = 'https://dsh.r2049.cn'
const credentialsKey = 'dshRemote.credentials.v1'
const devicesPath = '/api/v1/devices'
const refreshPath = '/api/v1/auth/refresh'
const exchangePath = '/api/v1/auth/browser-authorizations/exchange'
const deviceId = '0198abc0-1234-7abc-8123-123456789abc'

function tokens(suffix: string) {
  return {
    accessToken: `fixture-access-token-${suffix}`,
    refreshToken: `fixture-refresh-token-${suffix}`,
    accessTokenExpiresAt: Date.now() + 120_000,
    refreshTokenExpiresAt: Date.now() + 300_000,
  }
}

function credentials(overrides?: Partial<Credentials>): Credentials {
  return { serverUrl: server, deviceId, account: 'fixture@example.test', ...tokens('old'), ...overrides }
}

function host(id: string) {
  return { role: 'host', deviceId: id, name: `Host ${id}` }
}

function json(value: unknown): Response {
  return Response.json(value)
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(complete => { resolve = complete })
  return { promise, resolve }
}

interface Reply {
  ok?: boolean
  error?: string
  state?: AppState
}

interface Setup {
  stored?: Credentials | null
  permitted?: boolean
  waitForStorage?: Promise<void>
  handleFetch?: (path: string, options: RequestInit) => Response | Promise<Response>
}

async function start({ stored = credentials(), permitted = true, waitForStorage, handleFetch }: Setup = {}) {
  vi.resetModules()
  const storage = new Map<string, unknown>()
  if (stored !== null) storage.set(credentialsKey, JSON.stringify(stored))
  const listeners: Array<(message: unknown, sender: object, respond: (reply: Reply) => void) => boolean> = []
  const extension = {
    storage: {
      local: {
        get: vi.fn(async (key: string) => {
          await waitForStorage
          return { [key]: storage.get(key) }
        }),
        set: vi.fn(async (entries: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(entries)) storage.set(key, value)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of [keys].flat()) storage.delete(key)
        }),
      },
    },
    permissions: { contains: vi.fn(async () => permitted) },
    runtime: {
      getManifest: () => ({ version: '9.8.7' }),
      sendMessage: vi.fn(async (message: { type: string; state: AppState }) => structuredClone(message)),
      onMessage: { addListener: (listener: typeof listeners[number]) => listeners.push(listener) },
    },
    tabs: { create: vi.fn(), query: vi.fn(async () => [] as Array<{ id: number; active: boolean }>), update: vi.fn() },
    scripting: { executeScript: vi.fn(async (_options: { target: { tabId: number } }) => [] as Array<{ result: unknown }>) },
  }
  const fetch = vi.fn((url: string, options: RequestInit) => (
    handleFetch?.(new URL(url).pathname, options) ?? json({ items: [] })
  ))
  vi.stubGlobal('browser', extension)
  vi.stubGlobal('fetch', fetch)
  await import('../src/background.js')

  function send(message: Record<string, unknown>): Promise<Reply> {
    return new Promise(resolve => {
      for (const listener of listeners) {
        if (listener(message, {}, reply => resolve(structuredClone(reply)))) return
      }
      throw new Error('Background did not accept the message')
    })
  }

  return {
    fetch, extension, storage,
    command: (action: string, payload?: Record<string, unknown>) => send({ type: 'command', action, payload }),
    state: async () => (await send({ type: 'getState' })).state,
  }
}

describe('Firefox launcher event page', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('restores the first popup state without waiting for the device API', async () => {
    const store = deferred<void>()
    const app = await start({ waitForStorage: store.promise })
    const opening = app.state()
    expect(app.fetch).not.toHaveBeenCalled()
    store.resolve()
    expect(await opening).toMatchObject({ authorized: true, hostsLoaded: false, hostPermission: true })
    expect(app.fetch).not.toHaveBeenCalled()
  })

  it('can retry initialization when the first storage read fails', async () => {
    const app = await start()
    app.extension.storage.local.get.mockRejectedValueOnce(new Error('Storage temporarily unavailable.'))
    expect(await app.state()).toBeUndefined()
    expect(await app.state()).toMatchObject({ authorized: true })
  })

  it('keeps Firefox site permission checks before authorization', async () => {
    const app = await start({ stored: null, permitted: false })
    expect(await app.state()).toMatchObject({ authorized: false, hostPermission: false })
    expect(await app.command('authorizeFromWeb')).toMatchObject({ ok: false, error: expect.stringContaining('Grant access') })
    expect(app.extension.tabs.query).not.toHaveBeenCalled()
    expect(app.fetch).not.toHaveBeenCalled()
  })

  it('reports unavailable presence separately from an offline device', async () => {
    const app = await start({ handleFetch(path) {
      if (path === devicesPath) return json({ items: ['on', 'off', 'unknown'].map(host) })
      if (path.includes('/on/')) return json({ deviceId: 'on', online: true })
      if (path.includes('/off/')) return json({ deviceId: 'off', online: false })
      return new Response('<html>Unavailable</html>', { status: 503 })
    } })
    expect(await app.command('refresh')).toMatchObject({ ok: true })
    expect((await app.state())?.hosts.map(device => device.online)).toEqual([true, false, null])
    expect(await app.command('openHost', { deviceId: 'unknown' })).toMatchObject({ ok: false, error: expect.stringContaining('Could not check') })
    expect(app.extension.tabs.create).not.toHaveBeenCalled()
  })

  it('preserves login and shows the HTTP status for non-JSON gateway errors', async () => {
    const app = await start({ handleFetch: () => new Response('<html>Bad gateway</html>', { status: 502 }) })
    expect(await app.command('refresh')).toMatchObject({ ok: false, error: 'Server request failed (502).' })
    expect(await app.state()).toMatchObject({ authorized: true, hostsLoaded: false })
    expect(app.storage.has(credentialsKey)).toBe(true)
  })

  it('rotates an access token rejected during a presence check and retries with the new token', async () => {
    const rotated = tokens('new')
    const app = await start({ handleFetch(path, options) {
      if (path === refreshPath) return json(rotated)
      if (path === devicesPath) return json({ items: [host('on')] })
      const auth = new Headers(options.headers).get('Authorization')
      return auth === `Bearer ${rotated.accessToken}`
        ? json({ deviceId: 'on', online: true }) : new Response('Unauthorized', { status: 401 })
    } })
    expect(await app.command('refresh')).toMatchObject({ ok: true })
    expect((await app.state())?.hosts[0]?.online).toBe(true)
    expect(JSON.parse(String(app.storage.get(credentialsKey))).refreshToken).toBe(rotated.refreshToken)
    expect(app.fetch.mock.calls.filter(([url]) => url.endsWith(refreshPath))).toHaveLength(1)
  })

  it.each([false, true])('returns to authorization when refresh credentials expire (local expiry: %s)', async (localExpiry) => {
    const now = Date.now()
    const app = await start({
      stored: credentials({ accessTokenExpiresAt: now - 1, refreshTokenExpiresAt: localExpiry ? now - 1 : now + 300_000 }),
      handleFetch: () => new Response('Unauthorized', { status: 401 }),
    })
    expect(await app.command('refresh')).toMatchObject({ ok: true })
    expect(await app.state()).toMatchObject({ authorized: false, sessionExpired: true })
    expect(app.storage.has(credentialsKey)).toBe(false)
    expect(app.fetch).toHaveBeenCalledTimes(localExpiry ? 0 : 1)
  })

  it('keeps a transient refresh failure retryable', async () => {
    const app = await start({
      stored: credentials({ accessTokenExpiresAt: Date.now() - 1 }),
      handleFetch: () => new Response('Unavailable', { status: 503 }),
    })
    expect(await app.command('refresh')).toMatchObject({ ok: false, error: 'Server request failed (503).' })
    expect(await app.state()).toMatchObject({ authorized: true, sessionExpired: false })
    expect(app.storage.has(credentialsKey)).toBe(true)
  })

  it('tries other Remote Web tabs and advertises the manifest client version', async () => {
    const app = await start({ stored: null, handleFetch(path, options) {
      if (path === exchangePath) {
        expect(JSON.parse(String(options.body)).device.clientVersion).toBe('9.8.7')
        expect(new Headers(options.headers).get('Authorization')).toBe('Bearer fixture-web-token')
        return json({ account: 'fixture@example.test', ...tokens('new') })
      }
      return json({ items: [] })
    } })
    app.extension.tabs.query.mockResolvedValue([{ id: 2, active: false }, { id: 1, active: true }, { id: 3, active: false }])
    app.extension.scripting.executeScript.mockRejectedValueOnce(new Error('Tab closed'))
      .mockResolvedValueOnce([{ result: null }]).mockResolvedValueOnce([{ result: 'fixture-web-token' }])

    expect(await app.command('authorizeFromWeb')).toMatchObject({ ok: true })
    expect(app.extension.tabs.query).toHaveBeenCalledWith({ url: `${server}/*` })
    expect(app.extension.scripting.executeScript.mock.calls.map(([options]) => options.target.tabId)).toEqual([1, 2, 3])
    expect(await app.state()).toMatchObject({ authorized: true, hostsLoaded: true })
  })

  it('opens exactly one tab when two devices are clicked in quick succession', async () => {
    const gate = deferred<void>()
    const app = await start({ async handleFetch(path) {
      if (path === devicesPath) {
        await gate.promise
        return json({ items: ['one', 'two'].map(host) })
      }
      return json({ deviceId: path.includes('/one/') ? 'one' : 'two', online: true })
    } })
    const opening = app.command('openHost', { deviceId: 'one' })
    await vi.waitFor(() => expect(app.fetch).toHaveBeenCalled())
    expect(await app.command('openHost', { deviceId: 'two' })).toMatchObject({ ok: false })
    gate.resolve()
    expect(await opening).toMatchObject({ ok: true })
    expect(app.extension.tabs.create).toHaveBeenCalledTimes(1)
    expect(app.extension.tabs.create).toHaveBeenCalledWith({ url: `${server}/app/remote/one` })
  })

  it('signs out with the rotated token and leaves no stored credentials', async () => {
    const gate = deferred<Response>()
    const rotated = tokens('new')
    const app = await start({ stored: credentials({ accessTokenExpiresAt: Date.now() - 1 }), handleFetch(path) {
      if (path === refreshPath) return gate.promise
      if (path.endsWith('/self')) return new Response(null, { status: 204 })
      return json({ items: [] })
    } })
    const refresh = app.command('refresh')
    await vi.waitFor(() => expect(app.fetch).toHaveBeenCalled())
    const signOut = app.command('signOut')
    await vi.waitFor(async () => expect(await app.state()).toMatchObject({ signingOut: true }))
    gate.resolve(json(rotated))
    await refresh
    expect(await signOut).toMatchObject({ ok: true })
    expect(app.fetch).toHaveBeenCalledWith(`${server}/api/v1/devices/self`, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: `Bearer ${rotated.accessToken}` }),
    }))
    expect(app.storage.has(credentialsKey)).toBe(false)
    expect(await app.state()).toMatchObject({ authorized: false, signingOut: false })
  })

  it('retries storing a rotated token after temporary storage failure', async () => {
    const rotated = tokens('new')
    const app = await start({ stored: credentials({ accessTokenExpiresAt: Date.now() - 1 }), handleFetch(path) {
      return path === refreshPath ? json(rotated) : json({ items: [] })
    } })
    app.extension.storage.local.set.mockRejectedValueOnce(new Error('Storage temporarily unavailable.'))
    expect(await app.command('refresh')).toMatchObject({ ok: false })
    expect(await app.command('refresh')).toMatchObject({ ok: true })
    expect(JSON.parse(String(app.storage.get(credentialsKey))).refreshToken).toBe(rotated.refreshToken)
    expect(app.fetch.mock.calls.filter(([url]) => url.endsWith(refreshPath))).toHaveLength(1)
  })
})
