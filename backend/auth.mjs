import { createRemoteJWKSet, errors, jwtVerify } from 'jose'

export class IdentityUnavailable extends Error {}

const lifetime = 15 * 60

function endpoint(value) {
  if (typeof value !== 'string' || !/^https:\/\/[^\s#]+$/.test(value))
    throw Error('Configure HTTPS URLs for the issuer and signing keys.')
  const url = URL.parse(value)
  if (!url || url.username || url.password)
    throw Error('Identity provider URLs cannot include credentials.')
  return url
}

export function validateIssuer(issuer) {
  if (endpoint(issuer).search) throw Error('The issuer cannot contain a query.')
}

export const validSubject = sub => typeof sub === 'string' && /^[!-~]{1,255}$/.test(sub)

// Construct once at startup. Only the configured key set is trusted, regardless of token headers.
/**
 * @param {{ issuer: string, audience: string, jwksUrl: string }} config
 * @param {import('jose').JWTVerifyGetKey} [resolveKey] Local key set for isolated tests.
 */
export function createAuthenticator({ issuer, audience, jwksUrl }, resolveKey) {
  validateIssuer(issuer)
  if (typeof audience !== 'string' || !/^\S+$/.test(audience) || audience === issuer)
    throw Error('Configure a distinct API audience.')
  const url = endpoint(jwksUrl)
  const resolve = resolveKey ?? createRemoteJWKSet(url)
  const keys = async (header, token) => {
    try {
      return await resolve(header, token)
    } catch (err) {
      if (err instanceof errors.JWKSNoMatchingKey || err instanceof errors.JWKSMultipleMatchingKeys)
        throw err
      throw new IdentityUnavailable('Cannot retrieve the signing keys.')
    }
  }

  return async function authenticate(authorization) {
    const match =
      typeof authorization === 'string' &&
      /^Bearer +([a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+)$/i.exec(authorization)
    if (!match) throw Error('Expected a bearer access token.')

    const { payload } = await jwtVerify(match[1], keys, {
      algorithms: ['RS256'],
      issuer,
      audience,
      typ: 'at+jwt',
      requiredClaims: ['exp', 'iat', 'sub'],
      maxTokenAge: lifetime,
    })
    const { aud, sub, iat, exp, amr } = payload
    // jose checks audience membership and token age. Require a single audience and a short issued lifetime too.
    if (Array.isArray(aud) && aud.length !== 1) throw Error('Unexpected audience.')
    if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp) || exp - iat > lifetime)
      throw Error('Invalid token lifetime.')
    if (!validSubject(sub)) throw Error('Invalid subject.')
    if (
      amr !== undefined &&
      (!Array.isArray(amr) || !amr.every(method => typeof method === 'string'))
    )
      throw Error('Invalid authentication methods.')

    // Authorisation is resolved from current database memberships, never from a claimed role.
    return { issuer, subject: sub, mfa: Array.isArray(amr) && amr.includes('mfa'), expiresAt: exp }
  }
}
