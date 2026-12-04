/**
 * Cross-browser WebExtension namespace.
 *
 * Firefox exposes the promise-based API on `browser` and only supports the
 * callback-style `chrome` namespace, while Chrome exposes promises on
 * `chrome`. Preferring `browser` keeps every `await ext.*` call correct in
 * both browsers without changing call sites.
 */
export const ext: typeof chrome = (globalThis as { browser?: typeof chrome }).browser ?? chrome

/** Host permission this launcher needs to read the Web session and call the API. */
export const HOST_PERMISSION = 'https://dsh.r2049.cn/*'

/**
 * Firefox MV3 does not grant `host_permissions` at install time: they stay
 * optional until the user grants them. Chrome grants them on install, so
 * `contains()` is true there and `request()` is never reached.
 */
export async function hasHostPermission(): Promise<boolean> {
  try {
    return await ext.permissions.contains({ origins: [HOST_PERMISSION] })
  } catch {
    // Browsers without the permissions API grant manifest hosts on install.
    return true
  }
}

/**
 * Must be called from a user gesture (a popup click handler).
 *
 * `request()` runs before any other await so it stays inside the click's user
 * activation window, which Firefox requires. Browsers that reject the request
 * (Chrome only allows requesting optional permissions) fall back to `contains()`.
 */
export async function requestHostPermission(): Promise<boolean> {
  try {
    return await ext.permissions.request({ origins: [HOST_PERMISSION] })
  } catch {
    return await hasHostPermission()
  }
}
