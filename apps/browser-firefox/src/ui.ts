import { createIcons, ExternalLink, Laptop, LogOut, RefreshCw, Server, WifiOff } from 'lucide'
import { emptyState, isRecord, relativeTime, type AppState } from './common.js'
import { ext, requestHostPermission } from './ext.js'

const lucideIcons = { ExternalLink, Laptop, LogOut, RefreshCw, Server, WifiOff }
const lucideNames: Record<keyof typeof lucideIcons, string> = {
  ExternalLink: 'external-link',
  Laptop: 'laptop',
  LogOut: 'log-out',
  RefreshCw: 'refresh-cw',
  Server: 'server',
  WifiOff: 'wifi-off',
}

function icon(name: keyof typeof lucideIcons, size = 16): string {
  return `<i data-lucide="${lucideNames[name]}" aria-hidden="true" style="width:${size}px;height:${size}px"></i>`
}

async function sendCommand(action: string, payload: Record<string, unknown> = {}): Promise<void> {
  const response = await ext.runtime.sendMessage({ type: 'command', action, payload }) as { ok?: unknown; error?: unknown } | undefined
  if (response?.ok !== true) throw new Error(typeof response?.error === 'string' ? response.error : 'The launcher did not respond. Try again.')
}

export class Ui {
  private state: AppState = { ...emptyState }
  private startup: 'loading' | 'ready' | 'failed' = 'loading'
  private localError?: string

  async start(): Promise<void> {
    ext.runtime.onMessage.addListener((message: unknown) => {
      if (!isRecord(message) || message.type !== 'state' || !isRecord(message.state)) return
      this.state = message.state as unknown as AppState
      this.startup = 'ready'
      this.render()
    })
    window.setInterval(() => {
      if (this.state.authorized && !this.state.signingOut && !this.state.refreshing && this.state.openingHostId === undefined) {
        void sendCommand('refresh').catch(() => undefined)
      }
    }, 15_000)
    await this.loadState()
  }

  private async loadState(): Promise<void> {
    this.startup = 'loading'
    this.localError = undefined
    const previousState = this.state
    this.render()
    try {
      const response: unknown = await ext.runtime.sendMessage({ type: 'getState' })
      if (this.state === previousState) {
        if (!isRecord(response) || !isRecord(response.state)) {
          throw new Error(isRecord(response) && typeof response.error === 'string' ? response.error : authorizationCopy().loadError)
        }
        this.state = response.state as unknown as AppState
      }
    } catch (error) {
      if (this.state === previousState) {
        this.startup = 'failed'
        this.showError(error)
        return
      }
    }
    this.startup = 'ready'
    this.render()
    if (this.state.authorized && !this.state.signingOut && !this.state.refreshing && this.state.openingHostId === undefined) {
      void sendCommand('refresh').catch(error => this.showError(error))
    }
  }

  private render(): void {
    const root = document.getElementById('root')
    if (root === null) return
    if (this.startup !== 'ready') root.innerHTML = this.renderStartup()
    else root.innerHTML = this.state.authorized ? this.renderLauncher() : this.renderAuthorization()
    this.wire()
    createIcons({ icons: lucideIcons })
  }

  private renderStartup(): string {
    const copy = authorizationCopy()
    return `<main class="authorizationRoot">
      ${this.renderHeader(false)}
      <section class="authorizationContent">
        ${this.startup === 'loading' ? `<p role="status">${escapeHtml(copy.loading)}</p>` : `
          <button class="primary" id="retry" type="button">${escapeHtml(copy.retry)}</button>
          <div class="error" role="alert">${escapeHtml(this.localError ?? copy.loadError)}</div>`}
      </section>
    </main>`
  }

  private renderLauncher(): string {
    const copy = launcherCopy()
    const onlineCount = this.state.hosts.filter(host => host.online === true).length
    const hosts = [...this.state.hosts].sort((left, right) => Number(right.online === true) - Number(left.online === true))
    const rows = hosts.map(host => {
      const isOnline = host.online === true
      const opening = this.state.openingHostId === host.deviceId
      const disabled = !isOnline || this.state.openingHostId !== undefined || this.state.signingOut || this.state.hostPermission === false
      const status = isOnline ? copy.online : host.online === null ? copy.unknownPresence : copy.offline
      const detail = [platformLabel(host.platform), host.harnessVersion ? `Harness ${host.harnessVersion}` : undefined]
        .filter((value): value is string => value !== undefined)
        .join(' · ')
      const action = isOnline
        ? opening
          ? `${icon('RefreshCw', 15)}${escapeHtml(copy.opening)}`
          : ''
        : host.lastSeenAt === undefined
          ? ''
          : escapeHtml(copy.lastSeen(relativeTime(host.lastSeenAt)))
      const label = isOnline ? `${opening ? copy.opening : copy.open} ${host.name}` : undefined
      return `<button class="hostRow${isOnline ? '' : ' hostRowOffline'}${opening ? ' hostRowOpening' : ''}" type="button" data-host-id="${escapeHtml(host.deviceId)}"${label === undefined ? '' : ` aria-label="${escapeHtml(label)}"`} ${disabled ? 'disabled' : ''}>
        <span class="hostIcon">${icon('Laptop', 21)}</span>
        <span class="hostCopy"><strong>${escapeHtml(host.name)}</strong><span>${escapeHtml(detail || copy.ready)}</span></span>
        <span class="hostStatus"><span class="statusDot"></span>${escapeHtml(status)}</span>
        ${action ? `<span class="hostAction">${action}</span>` : ''}
      </button>`
    }).join('')
    const empty = `<div class="emptyState">${icon('WifiOff', 25)}<strong>${escapeHtml(copy.noMachines)}</strong><p>${escapeHtml(copy.noMachinesHint)}</p></div>`
    const count = this.state.hostsLoaded ? `<span class="count">${escapeHtml(copy.onlineCount(onlineCount, hosts.length))}</span>` : ''
    const progress = this.state.refreshing ? `<p role="status">${escapeHtml(copy.loadingHosts)}</p>` : ''
    const notice = this.state.notice ?? this.localError
    const permission = this.state.hostPermission === false
      ? `<div class="permissionCard"><p>${escapeHtml(copy.permissionNeeded)}</p><button class="primary" id="grantPermission" type="button" ${this.state.signingOut ? 'disabled' : ''}>${escapeHtml(copy.grantPermission)}</button></div>`
      : ''
    return `<main class="launcher">
      ${this.renderHeader(true)}
      <section class="hostSection" aria-labelledby="online-title">
        <div class="sectionHeading"><div><h1 id="online-title">${escapeHtml(copy.myMachines)}</h1><p>${escapeHtml(copy.machineHint)}</p></div>${count}</div>
        ${permission}
        ${notice === undefined ? '' : `<div class="error" role="alert">${escapeHtml(notice)}</div>`}
        <div class="hostList">${this.state.hostsLoaded ? rows || empty : progress}</div>
      </section>
      <footer class="launcherMeta"><span>${icon('Server', 13)}${escapeHtml(serverHost(this.state.settings?.serverUrl))}</span></footer>
    </main>`
  }

  private renderAuthorization(): string {
    const copy = authorizationCopy()
    const error = this.state.authorizationError ?? (this.state.sessionExpired ? copy.sessionExpired : this.localError)
    const permissionNote = this.state.hostPermission === false
      ? `<p class="permissionHint">${escapeHtml(copy.permissionNote)}</p>`
      : ''
    return `<main class="authorizationRoot">
      ${this.renderHeader(false)}
      <section class="authorizationContent" aria-labelledby="authorization-title">
        <div class="authorizationIntro"><h1 id="authorization-title">${escapeHtml(copy.title)}</h1><p>${escapeHtml(copy.overview)}</p></div>
        <button class="primary" id="authorizeWeb" type="button" ${this.state.authorizationBusy || this.state.signingOut ? 'disabled' : ''}>${escapeHtml(this.state.authorizationBusy ? copy.authorizing : copy.authorize)}${icon('ExternalLink', 16)}</button>
        ${error === undefined ? '' : `<div class="error" role="alert">${escapeHtml(error)}</div>`}
        ${permissionNote}
        <p class="authorizationNote">${escapeHtml(copy.note)}</p>
      </section>
    </main>`
  }

  private renderHeader(actions: boolean): string {
    const copy = launcherCopy()
    return `<header class="topbar">
      <div class="brand"><img src="media/icon.png" width="30" height="30" alt=""><span><strong>DeepSeek Harness Remote</strong>${this.state.account === undefined ? '' : `<small>${escapeHtml(this.state.account)}</small>`}</span></div>
      ${actions ? `<div class="topActions"><button class="iconButton" id="refresh" type="button" aria-label="${escapeHtml(copy.refresh)}" title="${escapeHtml(copy.refresh)}" ${this.state.refreshing || this.state.signingOut ? 'disabled' : ''}>${icon('RefreshCw', 17)}</button><button class="signOutButton" id="signOut" type="button" ${this.state.signingOut ? 'disabled' : ''}>${icon('LogOut', 15)}${escapeHtml(copy.signOut)}</button></div>` : ''}
    </header>`
  }

  private wire(): void {
    if (this.startup !== 'ready') {
      document.getElementById('retry')?.addEventListener('click', () => { void this.loadState() })
      return
    }
    if (!this.state.authorized) {
      document.getElementById('authorizeWeb')?.addEventListener('click', () => {
        this.localError = undefined
        // Request inside the click handler: Firefox requires a user gesture here.
        void this.authorize()
      })
      return
    }
    document.getElementById('grantPermission')?.addEventListener('click', () => {
      this.localError = undefined
      void this.grantPermission()
    })
    document.getElementById('refresh')?.addEventListener('click', () => {
      this.localError = undefined
      void sendCommand('refresh').catch(error => this.showError(error))
    })
    document.getElementById('signOut')?.addEventListener('click', () => {
      if (!window.confirm(launcherCopy().signOutConfirm)) return
      void sendCommand('signOut').catch(error => this.showError(error))
    })
    document.querySelectorAll<HTMLElement>('[data-host-id]').forEach(row => row.addEventListener('click', () => {
      const deviceId = row.dataset.hostId
      if (deviceId === undefined) return
      this.localError = undefined
      void sendCommand('openHost', { deviceId }).then(() => window.close()).catch(error => this.showError(error))
    }))
  }

  private async authorize(): Promise<void> {
    if (!(await requestHostPermission())) {
      this.showError(new Error(permissionDeniedCopy()))
      return
    }
    await sendCommand('syncPermissions').catch(() => undefined)
    await sendCommand('authorizeFromWeb').catch(error => this.showError(error))
  }

  private async grantPermission(): Promise<void> {
    if (!(await requestHostPermission())) {
      this.showError(new Error(permissionDeniedCopy()))
      return
    }
    await sendCommand('syncPermissions').catch(() => undefined)
    await sendCommand('refresh').catch(error => this.showError(error))
  }

  private showError(error: unknown): void {
    this.localError = error instanceof Error && error.message ? error.message : 'Something went wrong. Try again.'
    this.render()
  }
}

function serverHost(value: string | undefined): string {
  if (value === undefined) return ''
  try { return new URL(value).host } catch { return value }
}

function platformLabel(value: string): string {
  if (value === 'darwin') return 'macOS'
  if (value === 'win32') return 'Windows'
  if (value === 'linux') return 'Linux'
  return value || 'Computer'
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function permissionDeniedCopy(): string {
  return navigator.language.toLowerCase().startsWith('zh')
    ? '未授予 dsh.r2049.cn 的访问权限，无法继续。'
    : 'Access to dsh.r2049.cn was not granted, so this cannot continue.'
}

function launcherCopy() {
  if (navigator.language.toLowerCase().startsWith('zh')) return {
    myMachines: '我的设备', machineHint: '查看所有机器，选择在线机器继续工作', onlineCount: (online: number, total: number) => `${online}/${total} 台在线`, online: '在线', offline: '离线', open: '进入', ready: '可以进入', opening: '正在打开', refresh: '刷新', signOut: '退出',
    signOutConfirm: '退出插件并清理插件自己的授权？这不会退出 Remote Web。', noMachines: '暂无机器', noMachinesHint: '在远端电脑启动 DeepSeek Harness，并确认 Remote Host 已启用。',
    lastSeen: (time: string) => `最近在线 ${time.replace(' ago', '前')}`,
    permissionNeeded: 'Firefox 默认不授予站点访问权限，需要授权后才能读取设备列表。', grantPermission: '授予访问权限',
    unknownPresence: '状态未知', loadingHosts: '正在获取设备列表…',
  }
  return {
    myMachines: 'My devices', machineHint: 'See every machine and choose one that is online', onlineCount: (online: number, total: number) => `${online}/${total} online`, online: 'Online', offline: 'Offline', open: 'Open', ready: 'Ready to open', opening: 'Opening', refresh: 'Refresh', signOut: 'Sign out',
    signOutConfirm: 'Sign out of the extension and remove only its authorization? Remote Web stays signed in.', noMachines: 'No machines yet', noMachinesHint: 'Start DeepSeek Harness on the remote computer and make sure Remote Host is enabled.',
    lastSeen: (time: string) => `Last seen ${time}`,
    permissionNeeded: 'Firefox does not grant site access by default. Grant it to read your device list.', grantPermission: 'Grant access',
    unknownPresence: 'Unknown', loadingHosts: 'Loading devices…',
  }
}

function authorizationCopy() {
  if (navigator.language.toLowerCase().startsWith('zh')) return {
    title: '一次连接，随时可用。', overview: '登录 Remote Web，查看设备并继续工作。', authorize: '使用 Web 登录', authorizing: '正在连接…',
    note: '尚未登录时，会先打开 Remote Web；登录后回到插件继续。',
    permissionNote: '首次使用需要授予 dsh.r2049.cn 的访问权限，点击上方按钮即可。',
    loading: '正在读取登录状态…', loadError: '无法连接插件后台，请重试。', retry: '重试', sessionExpired: '插件登录已过期，请重新授权。',
  }
  return {
    title: 'Connect once. Ready whenever you are.', overview: 'Sign in to Remote Web to see your devices and continue working.', authorize: 'Use Web sign-in', authorizing: 'Connecting…',
    note: 'If needed, sign in to Remote Web first, then return here to continue.',
    permissionNote: 'First use requires access to dsh.r2049.cn. The button above asks for it.',
    loading: 'Checking sign-in status…', loadError: 'Could not reach the extension. Try again.', retry: 'Try again', sessionExpired: 'The extension session expired. Sign in again.',
  }
}
