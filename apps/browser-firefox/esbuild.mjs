import { build } from 'esbuild'
import { rm } from 'node:fs/promises'

const production = process.env.NODE_ENV === 'production'

await rm('dist', { recursive: true, force: true })

await build({
  entryPoints: ['src/popup.ts', 'src/background.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'browser',
  // Classic script: Firefox MV3 loads background.scripts as an event-page
  // document script, so the bundle stays an IIFE rather than an ES module.
  format: 'iife',
  target: ['firefox140'],
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
})
