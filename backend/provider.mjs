import * as oidc from 'openid-client'
import { validateIssuer, validSubject } from './auth.mjs'

export function validateOrigin(origin) {
  const url = typeof origin === 'string' && URL.parse(origin)
  if (
    !url ||
    url.origin !== origin ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))
  )
    throw Error('Set an exact HTTPS origin without a trailing slash. Only loopback may use HTTP.')
}

function endpoint(value) {
  const url = typeof value === 'string' && URL.parse(value)
  if (!url || url.protocol !== 'https:' || url.username || url.password || value.includes('#'))
    throw Error('Configure HTTPS provider endpoints without credentials or fragments.')
  return value
}

const present = value => typeof value === 'string' && value.trim().length > 0

// The server owns the confidential client and stores pending attempts. Never send the verifier to the browser.
export function createProvider(
  {
    issuer,
    jwksUrl,
    audience,
    clientId,
    clientSecret,
    authorizationUrl,
    tokenUrl,
    origin,
    scope = 'openid',
  },
  fetchForTests = undefined,
) {
  validateOrigin(origin)
  validateIssuer(issuer)
  if (!present(clientId) || !present(clientSecret))
    throw Error('Configure the OIDC client credentials.')
  if (!present(audience) || audience === clientId || audience === issuer)
    throw Error('Configure a distinct API audience.')
  if (!present(scope) || !scope.split(' ').includes('openid'))
    throw Error('Include the openid scope.')
  const redirect = origin + '/auth/callback'
  const config = new oidc.Configuration(
    {
      issuer,
      authorization_endpoint: endpoint(authorizationUrl),
      token_endpoint: endpoint(tokenUrl),
      jwks_uri: endpoint(jwksUrl),
      id_token_signing_alg_values_supported: ['RS256'],
    },
    clientId,
    { id_token_signed_response_alg: 'RS256' },
    oidc.ClientSecretBasic(clientSecret),
  )
  config.timeout = 5
  if (fetchForTests) config[oidc.customFetch] = fetchForTests
  oidc.enableNonRepudiationChecks(config)

  async function start() {
    const state = oidc.randomState()
    const nonce = oidc.randomNonce()
    const verifier = oidc.randomPKCECodeVerifier()
    const url = oidc.buildAuthorizationUrl(config, {
      response_type: 'code',
      redirect_uri: redirect,
      audience,
      scope,
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
    })
    return { url: url.href, pending: { state, nonce, verifier } }
  }

  async function finish(url, pending) {
    if (!(url instanceof URL) || url.href.split('?')[0] !== redirect || url.href.includes('#'))
      throw Error('Unexpected callback URL.')
    if (!pending || ![pending.state, pending.nonce, pending.verifier].every(present))
      throw Error('No pending sign-in.')
    const tokens = await oidc.authorizationCodeGrant(config, url, {
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      pkceCodeVerifier: pending.verifier,
      idTokenExpected: true,
    })
    if (tokens.token_type !== 'bearer') throw Error('Expected a bearer access token.')
    const subject = tokens.claims()?.sub
    if (!validSubject(subject)) throw Error('Invalid identity subject.')
    // The API independently verifies the access token and matches its subject before granting a session.
    return { accessToken: tokens.access_token, subject }
  }

  return { start, finish }
}
