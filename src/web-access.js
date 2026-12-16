import { GAME } from './product.js'
const savedKey = GAME + '_web_profile'
const flowKey = GAME + '_link'
const tempKey = GAME + '_session'

// Вход через провайдера открывает уже связанный профиль, а не выпускает
// новый постоянный личный код. Код нужен для изменения привязок.
export async function webAccess(p, request) {
  const key = localStorage.getItem(savedKey)
  let temporary = sessionStorage.getItem(tempKey)
  p.web = true
  p.service = 'Сайт'
  p.signIn = async (code, guest) => {
    const x = await request('web-session', code ? { key: code } : { create: true, guest })
    localStorage.setItem(savedKey, x.key)
    sessionStorage.removeItem(tempKey)
    location.reload()
  }
  const query = new URLSearchParams(location.search)
  if (query.has('code') || query.has('error') || query.has('state')) {
    history.replaceState(null, '', location.pathname)
    const raw = sessionStorage.getItem(flowKey)
    sessionStorage.removeItem(flowKey)
    p.notice = 'Вход прерван. Профиль не изменён.'
    if (raw) {
      const f = JSON.parse(raw)
      const state = query.get('state')
      if (
        query.get('code') &&
        !query.has('error') &&
        state === f.state &&
        !!f.token === !!key &&
        !temporary
      ) {
        try {
          const answer = await request(
            'web-finish',
            { key, proof: f.proof, state, code: query.get('code'), device: query.get('device_id') },
            f.token
          )
          if (answer.linked) p.notice = 'Способ входа привязан к профилю сайта.'
          else {
            temporary = answer.token
            sessionStorage.setItem(tempKey, temporary)
            p.notice = 'Загружен связанный профиль сайта.'
          }
        } catch (e) {
          p.notice =
            e.status === 409
              ? 'Этот вход уже связан с другим профилем. Профили не объединены.'
              : e.status === 404
                ? 'Сначала войдите по личному коду сайта и привяжите этот способ входа.'
                : 'Вход не подтверждён. Проверьте профиль и повторите.'
        }
      }
    }
  }
  let session
  if (key || temporary) {
    try {
      session = key ? await request('web-session', { key }) : await request('web-resume', {}, temporary)
    } catch (error) {
      if (error.status !== 401) throw error
      if (key) {
        // Не терять старый код при переключении тестового окружения.
        p.code = key
        p.notice = 'Код не принят. Сохраните его перед выходом и проверьте, где был создан профиль.'
      } else p.notice = 'Сеанс истёк. Войдите снова.'
      sessionStorage.removeItem(tempKey)
    }
  }
  p.logout = async () => {
    if (session) await request('web-logout', {}, session.token).catch(() => {})
    if (localStorage.getItem(savedKey) === key) localStorage.removeItem(savedKey)
    sessionStorage.removeItem(flowKey)
    sessionStorage.removeItem(tempKey)
    location.reload()
  }
  p.providers = session?.providers || (await request('web-options')).providers
  if (!session && key) return
  p.authorize = async (provider) => {
    const token = session?.token
    const { url, state, proof } = await request('web-begin', { provider, key }, token)
    sessionStorage.setItem(flowKey, JSON.stringify({ state, proof, token }))
    location.assign(url)
  }
  if (!session) return
  p.code = key
  p.unlink = async (provider) => {
    await request('web-unlink', { provider, key }, session.token)
    location.reload()
  }
  p.name = 'Профиль ' + session.webId.slice(0, 8)
  p.identity = 'site_' + session.webId
  p.authorized = true
  return session
}
