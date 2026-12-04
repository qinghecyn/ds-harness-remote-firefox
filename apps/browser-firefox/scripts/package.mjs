/**
 * Assembles a release-ready extension folder in `build/firefox`.
 *
 * The result contains only what Firefox loads (manifest, popup, styles,
 * locales, icon and the minified bundle), so it can be zipped as-is for
 * addons.mozilla.org or loaded directly from about:debugging.
 */
import { build } from 'esbuild'
import { cp, mkdir, rm } from 'node:fs/promises'

const out = 'build/firefox'

await rm('build', { recursive: true, force: true })
await mkdir(`${out}/dist`, { recursive: true })

await build({
  entryPoints: ['src/popup.ts', 'src/background.ts'],
  outdir: `${out}/dist`,
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['firefox140'],
  minify: true,
  sourcemap: false,
  logLevel: 'info',
})

for (const item of ['manifest.json', 'popup.html', 'styles.css', '_locales', 'media']) {
  await cp(item, `${out}/${item}`, { recursive: true })
}

console.log(`Packaged extension in ${out}`)
