import { createHash, randomBytes } from 'node:crypto'
import { check, digest, matches, random } from './service.js'

// Поток живёт пять минут в одном процессе. Секрет привязки вкладки не
// передаётся провайдеру. Долгоживущие токены провайдеров не сохраняем.
export function providers(env, clock, transport = fetch) {
  const ya = env.WEB_YANDEX_ID,
    vk = env.WEB_VK_ID,
    origin = env.WEB_ORIGIN
  if (ya || vk) {
    check(env.WEB_ENABLE === '1' && /^https:\/\//.test(origin) && new URL(origin).origin === origin)
    if (ya) check(/^[A-Za-z0-9_-]{8,100}$/.test(ya))
    if (vk) check(/^[1-9]\d{0,19}$/.test(vk))
  }
  const enabled = [
    ...(ya ? ['yandex'] : []),
    ...(vk ? ['vk', ...(env.WEB_OK_LOGIN === '1' ? ['ok'] : [])] : []),
  ]
  const flows = new Map()
  function begin(provider, owner) {
    check(enabled.includes(provider), 404)
    const isYa = provider === 'yandex',
      state = random(),
      proof = random(),
      verifier = randomBytes(48).toString('base64url')
    const fields = new URLSearchParams({
      response_type: 'code',
      client_id: isYa ? ya : vk,
      redirect_uri: origin + '/',
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: isYa ? 'S256' : 's256',
    })
    if (provider === 'ok') fields.set('provider', 'ok_ru')
    for (const [k, v] of flows) if (v.until <= clock()) flows.delete(k)
    check(flows.size < 512, 429)
    flows.set(state, { owner, proof: digest(proof), verifier, isYa, until: clock() + 300000 })
    return {
      proof,
      state,
      url: (isYa ? 'https://oauth.yandex.ru/authorize?' : 'https://id.vk.com/authorize?') + fields,
    }
  }
  async function finish({ state, proof, code, device }, owner) {
    const f = flows.get(state)
    check(
      f &&
        f.until > clock() &&
        f.owner === owner &&
        typeof proof === 'string' &&
        matches(digest(proof), f.proof),
      401
    )
    flows.delete(state)
    check(typeof code === 'string' && code.length > 0 && code.length <= 2048)
    const signal = AbortSignal.timeout(4200)
    const json = async (url, options) => {
      const r = await transport(url, { ...options, signal, redirect: 'error' })
      check(r.ok, 401)
      return r.json()
    }
    const client = f.isYa ? ya : vk
    const params = new URLSearchParams({
      grant_type: 'authorization_code',
      code_verifier: f.verifier,
      client_id: client,
    })
    if (f.isYa) {
      params.set('code', code)
      if (env.WEB_YANDEX_SECRET) params.set('client_secret', env.WEB_YANDEX_SECRET)
    } else {
      check(typeof device === 'string' && device.length > 0 && device.length <= 512)
      params.set('device_id', device)
      params.set('state', state)
      params.set('redirect_uri', origin + '/')
    }
    const token = await json(
      f.isYa ? 'https://oauth.yandex.ru/token' : 'https://id.vk.com/oauth2/auth?' + params,
      { method: 'POST', body: f.isYa ? params : new URLSearchParams({ code }) }
    )
    check(!token.error && typeof token.access_token === 'string' && token.access_token.length > 0, 401)
    let subject
    if (f.isYa) {
      const me = await json('https://login.yandex.ru/info?format=json', {
        headers: { authorization: 'OAuth ' + token.access_token },
      })
      check(me.client_id === client && typeof me.psuid === 'string' && me.psuid.length > 0, 401)
      subject = me.psuid
    } else {
      check(
        matches(token.state, state) &&
          /^[1-9]\d{0,19}$/.test(String(token.user_id)) &&
          (typeof token.user_id === 'string' || Number.isSafeInteger(token.user_id)),
        401
      )
      subject = String(token.user_id)
    }
    return { provider: f.isYa ? 'yandex' : 'vk', account: digest(client + ':' + subject) }
  }
  return { enabled, begin, finish }
}
