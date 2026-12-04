/**
 * Response schemas the launcher validates.
 *
 * Vendored verbatim from `@dsh-remote/protocol`
 * (packages/protocol/src/index.ts) so this Firefox build stays self-contained
 * while keeping the exact same server contract checks.
 */
import { z } from 'zod'

const MAX_AUTH_TOKEN_LENGTH = 8 * 1024

const utf8Length = (value: string): number => new TextEncoder().encode(value).byteLength

const boundedUtf8Schema = (minimum: number, maximum: number): z.ZodType<string> => z.string()
  .refine(value => utf8Length(value) >= minimum && utf8Length(value) <= maximum)

const authTokenSchema = boundedUtf8Schema(16, MAX_AUTH_TOKEN_LENGTH)
const expiresAtSchema = z.number().int().positive().safe()

export interface DeviceTokenPair {
  accessToken: string
  accessTokenExpiresAt: number
  refreshToken: string
  refreshTokenExpiresAt: number
}

export interface BrowserAuthorizationExchangeResponse extends DeviceTokenPair {
  account: string
}

export const deviceTokenPairSchema: z.ZodType<DeviceTokenPair> = z.object({
  accessToken: authTokenSchema,
  accessTokenExpiresAt: expiresAtSchema,
  refreshToken: authTokenSchema,
  refreshTokenExpiresAt: expiresAtSchema,
}).strict()

export const browserAuthorizationExchangeResponseSchema: z.ZodType<BrowserAuthorizationExchangeResponse> = z.object({
  accessToken: authTokenSchema,
  accessTokenExpiresAt: expiresAtSchema,
  refreshToken: authTokenSchema,
  refreshTokenExpiresAt: expiresAtSchema,
  account: boundedUtf8Schema(1, 254).refine(value => value.trim().length > 0),
}).strict()
