/**
 * Minimal key material helper for the launcher identity.
 *
 * Vendored from `@dsh-remote/crypto` (packages/crypto/src/index.ts) so this
 * Firefox build stays self-contained: the launcher only ever needs
 * `generateKeyPair()` to register its own device identity.
 */
import { x25519 } from '@noble/curves/ed25519'

export interface KeyPair {
  publicKey: string
  privateKey: string
}

export function generateKeyPair(privateKeyBytes?: Uint8Array): KeyPair {
  const privateKey = privateKeyBytes ?? x25519.utils.randomPrivateKey()
  if (privateKey.byteLength !== 32) throw new Error('X25519 private keys must be 32 bytes')
  const publicKey = x25519.getPublicKey(privateKey)
  return {
    privateKey: toBase64Url(privateKey),
    publicKey: toBase64Url(publicKey),
  }
}

export function toBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join('')
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}
