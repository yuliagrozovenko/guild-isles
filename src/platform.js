import { connectYandexStore } from './market.js'
import { fresh, readSave } from './campaign.js'
import { validCheckpoint } from './game.js'
import { PRODUCT } from './product.js'
export { PRODUCT }
export const LEGACY_SAVE_KEY = 'guild_isles_v1'
export const SAVE_KEY = 'guild_isles_expeditions_v1'
const hasData = (raw) => raw != null && raw !== ''
function remoteProgress(platform, current, previous) {
  const modern = hasData(current)
  const source = modern ? current : previous
  platform.remote = readSave(source)
  platform.legacyRemote = !modern && !!platform.remote
  platform.saveBlocked = hasData(source) && !platform.remote
}
function retainsKnownProgress(remote, local) {
  if (remote.run !== null && remote.run !== undefined && !validCheckpoint(remote.level, remote.run))
    return false
  if (!local) return true
  if (!local.stars.every((stars, level) => remote.stars[level] >= stars)) return false
  if (local.medals?.some((level) => !remote.medals?.includes(level))) return false
  const before = local.run
  if (!before) return true
  const after = remote.run
  if (!after || after.level !== before.level || after.turn < before.turn) return false
  return after.turn > before.turn || JSON.stringify(after.ports) === JSON.stringify(before.ports)
}
function encodeBridge(state) {
  // Старые оболочки Bridge расходуют место и на JSON-экранирование.
  // 500 звёзд храним в 500 цифрах, печати — по две цифры base36.
  return JSON.stringify({
    ...state,
    stars: state.stars.join(''),
    medals: state.medals?.map((n) => n.toString(36).padStart(2, '0')).join(''),
    packed: 1,
  })
}
function decodeBridge(value) {
  if (!hasData(value)) return value
  try {
    const data = JSON.parse(value)
    if (data?.packed === undefined)
      return data && typeof data === 'object' && !Array.isArray(data) ? data : value
    const { packed, stars, medals, ...rest } = data
    if (
      packed !== 1 ||
      typeof stars !== 'string' ||
      !/^[1-3]*$/.test(stars) ||
      (medals !== undefined && (typeof medals !== 'string' || !/^(?:[a-z0-9]{2})*$/.test(medals)))
    )
      return value
    return {
      ...rest,
      stars: Array.from(stars, Number),
      ...(medals !== undefined ? { medals: medals.match(/.{2}/g)?.map((n) => parseInt(n, 36)) || [] } : {}),
    }
  } catch {
    return value
  }
}
function limit(promise, ms = 3500) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('SDK timeout')), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

function basic() {
  return { identity: 'browser', ready() {}, gameplay() {}, premium: false, ad: null, product: null }
}

export async function yandex(window, paid, pause) {
  const storeEnabled = import.meta.env?.MODE !== 'yandex-ads' && paid
  const sdk = await limit(window.YaGames.init())
  // Сейчас переведён только русский интерфейс. Язык платформы важнее
  // браузерного, а неизвестный код не должен скрыть единственную локаль.
  const requested = sdk.environment?.i18n?.lang?.toLowerCase?.().split('-')[0]
  const locale = ['ru'].find((code) => code === requested) ?? 'ru'
  if (window.document?.documentElement) window.document.documentElement.lang = locale
  const platform = basic()
  platform.identity = 'ya'
  platform.service = 'Яндекс Игры'
  sdk.on?.('game_api_pause', () => pause('sdk', true))
  sdk.on?.('game_api_resume', () => pause('sdk', false))
  platform.ready = () => sdk.features?.LoadingAPI?.ready()
  platform.gameplay = (active) => {
    const api = sdk.features?.GameplayAPI
    if (active) api?.start()
    else api?.stop()
  }
  if (sdk.adv?.showRewardedVideo) {
    platform.ad = () =>
      new Promise((resolve) => {
        let earned = false
        sdk.adv.showRewardedVideo({
          callbacks: {
            onRewarded: () => {
              earned = true
            },
            onClose: () => resolve(earned),
            onError: () => resolve(false),
          },
        })
      })
  }
  let player
  async function cloud() {
    const current = await limit(sdk.getPlayer())
    player = current
    platform.identity = 'ya_' + (player.getUniqueID?.() || 'guest')
    platform.authorized = player.isAuthorized?.() === true
    if (platform.authorized) platform.name = player.getName?.() || ''
    if (!platform.authorized && sdk.auth?.openAuthDialog) {
      platform.login = async () => {
        await sdk.auth.openAuthDialog()
        platform.remote = null
        platform.write = null
        platform.product = null
        platform.offers = {}
        platform.premium = platform.golden = platform.effect = false
        platform.reserve = 0
        platform.withdraw = platform.restore = platform.buy = null
        platform.conflict =
          platform.pending =
          platform.saveBlocked =
          platform.legacyRemote =
          platform.recoveryPending =
            false
        player = null
        platform.premium = false
        await cloud().catch(() => {
          player = null
          platform.authorized = false
          platform.identity += '_offline'
        })
        if (storeEnabled) await store().catch(() => {})
        return platform.authorized
      }
    } else platform.login = null
    const data = await limit(player.getData([SAVE_KEY, LEGACY_SAVE_KEY]))
    remoteProgress(platform, data[SAVE_KEY], data[LEGACY_SAVE_KEY])
    platform.write = platform.saveBlocked ? null : (state) => current.setData({ [SAVE_KEY]: state }, true)
  }
  async function store() {
    if (platform.saveBlocked || !platform.authorized || !player || !platform.write) return
    const payments = await limit(sdk.getPayments({ signed: false }))
    await connectYandexStore(platform, payments, player, SAVE_KEY, limit, LEGACY_SAVE_KEY)
  }
  await cloud().catch(() => {
    player = null
    platform.authorized = false
    platform.identity += '_offline'
  })
  if (storeEnabled) await store().catch(() => {})
  return platform
}

export async function vk(bridge, query, pause) {
  const platform = basic()
  const dedicatedOK = import.meta.env?.MODE === 'ok' || import.meta.env?.MODE === 'ok-paid'
  const hosted = import.meta.env?.MODE === 'vk-paid' || dedicatedOK
  // Скрытие и границы могут прийти до ответа на Init.
  let hidden = false
  function onEvent({ detail }) {
    if (!detail) return
    if (detail.type === 'VKWebAppViewHide' || detail.type === 'VKWebAppViewRestore') {
      hidden = detail.type === 'VKWebAppViewHide'
      pause('sdk', hidden)
    }
    if (
      (detail.type === 'VKWebAppUpdateConfig' || detail.type === 'VKWebAppUpdateInsets') &&
      detail.data?.insets
    )
      for (const k of ['top', 'right', 'bottom', 'left']) {
        const n = detail.data.insets[k]
        if (Number.isFinite(n) && n >= 0 && n <= 160)
          document.documentElement.style.setProperty('--inset-' + k, n + 'px')
      }
  }
  bridge.subscribe(onEvent)
  try {
    await limit(bridge.send('VKWebAppInit'))
  } catch (error) {
    bridge.unsubscribe?.(onEvent)
    if (hidden) pause('sdk', false)
    throw error
  }
  // Подпись относится ко всему снимку параметров. Если URL неполный,
  // берём снимок Bridge целиком и не дополняем его полями из URL.
  const signalsOK = (fields) =>
    fields.get('vk_client') === 'ok' ||
    fields.get('vk_platform')?.startsWith('ok') ||
    fields.has('vk_ok_app_id') ||
    fields.has('vk_ok_user_id')
  const requiresOK = dedicatedOK || signalsOK(query)
  const complete = (fields) =>
    ['sign', 'vk_user_id', 'vk_app_id', 'vk_ts'].every((key) => fields.get(key)) &&
    (!(requiresOK || signalsOK(fields)) ||
      (fields.get('vk_client') === 'ok' && fields.get('vk_ok_app_id') && fields.get('vk_ok_user_id')))
  let launch = {}
  if (hosted ? !complete(query) : !query.get('vk_user_id')) {
    try {
      launch = await limit(bridge.send('VKWebAppGetLaunchParams'), 1500)
    } catch {
      /* older clients */
    }
  }
  if (hosted && !complete(query)) query = new URLSearchParams(launch || {})
  else if (!hosted && launch?.sign && !query.get('sign')) query = new URLSearchParams(launch)
  launch ??= {}
  const client = query.get('vk_client') || launch.vk_client || 'vk'
  const uid = String(query.get('vk_user_id') || launch.vk_user_id || '')
  const ok =
    client.startsWith('ok') || (query.get('vk_platform') || launch.vk_platform || '').startsWith('ok')
  platform.service = ok ? 'Одноклассники' : 'ВКонтакте'
  platform.authorized = /^[1-9]\d*$/.test(uid)
  platform.identity = (ok ? 'ok_' : 'vk_') + (platform.authorized ? uid : 'guest')
  // Opening the mini app already supplies a platform session. Reading the
  // display name is optional, never used to verify payments or saved progress.
  platform.profile = async () => {
    const info = await limit(bridge.send('VKWebAppGetUserInfo'))
    if (!info?.first_name) return false
    platform.name = info.first_name
    platform.authorized = true
    return true
  }
  async function cloud() {
    const { keys } = await limit(bridge.send('VKWebAppStorageGet', { keys: [SAVE_KEY, LEGACY_SAVE_KEY] }))
    const read = (key) => keys.find((k) => k.key === key)?.value
    remoteProgress(platform, decodeBridge(read(SAVE_KEY)), read(LEGACY_SAVE_KEY))
    platform.write = platform.saveBlocked
      ? null
      : async (state) => {
          const result = await bridge.send('VKWebAppStorageSet', {
            key: SAVE_KEY,
            value: encodeBridge(state),
          })
          if (result?.result !== true) throw Error('Save not confirmed')
        }
  }
  async function ads() {
    const args = { ad_format: 'reward' }
    if (!(await limit(bridge.send('VKWebAppCheckNativeAds', args)))?.result) return
    platform.ad = async () => (await bridge.send('VKWebAppShowNativeAds', args))?.result === true
  }
  if (!hosted) await Promise.allSettled([cloud(), ads()])
  else {
    platform.authorized = false
    platform.profile = null
    platform.identity = (ok ? 'ok' : 'vk') + '_offline'
    if (!complete(query) || (dedicatedOK && client !== 'ok')) {
      platform.service += ' · вход не подтверждён'
      return platform
    }
    const { host } = await import('./host.js')
    // A failed signed session must not overwrite the platform or another environment.
    platform.write = null
    try {
      await host(platform, bridge, query, readSave)
      await ads().catch(() => {})
    } catch {
      platform.remote = null
      platform.service += ' · вход не подтверждён'
    }
  }
  return platform
}

export async function connect(pause) {
  if (
    import.meta.env.MODE === 'site' &&
    window.top === window.self &&
    ![...new URLSearchParams(location.search).keys()].some((key) => key === 'sign' || key.startsWith('vk_'))
  ) {
    const p = basic()
    const { host } = await import('./host.js')
    try {
      await host(p, null, null, readSave)
    } catch {
      p.web = false
      p.service = 'Сайт · нет связи'
    }
    return p
  }
  try {
    if (
      import.meta.env.MODE === 'yandex' ||
      import.meta.env.MODE === 'yandex-ads' ||
      import.meta.env.MODE === 'yandex-restore'
    ) {
      return await yandex(window, import.meta.env.MODE !== 'yandex-ads', pause)
    }
    if (
      import.meta.env.MODE === 'vk' ||
      import.meta.env.MODE === 'vk-paid' ||
      import.meta.env.MODE === 'ok' ||
      import.meta.env.MODE === 'ok-paid'
    ) {
      const { default: bridge } = await import('@vkontakte/vk-bridge')
      return await vk(bridge, new URLSearchParams(location.search), pause)
    }
  } catch (e) {
    console.warn('Игра запущена локально. Платформа недоступна.', e)
  }
  return basic()
}

// Writes are serialized. While one is in flight, only retain the latest state.
export function storage(platform) {
  const localKey = SAVE_KEY + ':' + platform.identity
  const oldKey = LEGACY_SAVE_KEY + ':' + platform.identity
  let local = null
  let modern = false
  let corrupt = false
  let reread = false
  const flag = localKey + ':reread'
  platform.reread = () => {
    try {
      localStorage.setItem(flag, '1')
    } catch {}
  }
  try {
    reread = !!localStorage.getItem(flag)
    const current = localStorage.getItem(localKey)
    modern = hasData(current)
    local = readSave(modern ? current : localStorage.getItem(oldKey))
    corrupt = modern && !local
  } catch {
    /* private browsing */
  }
  const backup = local
  // Копия старой программы не должна перекрывать новую только из-за даты
  // записи. Сравнение даты применяется к двум копиям одного формата/ключа.
  if (!modern && platform.remote && !platform.legacyRemote) local = null
  const preferLocal =
    local &&
    (!platform.remote || (modern && platform.legacyRemote) || local.updated >= platform.remote.updated)
  let state = preferLocal ? local : platform.remote || fresh()
  if (corrupt) platform.saveBlocked = true
  if (platform.server && platform.remote && local && platform.revision !== local.serverRevision) local = null
  if (platform.server && platform.remote) {
    // Retain a newer offline snapshot only if its base revision still matches.
    if (!local || platform.revision !== local.serverRevision) state = structuredClone(platform.remote)
  }
  // После неясного списания облако должно подтвердить и баланс, и прогресс.
  // Наличие функции записи не доказывает, что облачная копия уже доступна.
  const confirmed =
    reread &&
    !!platform.write &&
    !platform.saveBlocked &&
    !!platform.remote &&
    !platform.legacyRemote &&
    retainsKnownProgress(platform.remote, backup)
  if (reread && !confirmed) {
    platform.recoveryPending = platform.conflict = true
    state = backup || state
  } else if (confirmed) {
    state = structuredClone(platform.remote)
  }
  const write = platform.write
  let inFlight = Promise.resolve()
  const cache = () => {
    try {
      localStorage.setItem(
        localKey,
        JSON.stringify(platform.server ? { ...state, serverRevision: platform.revision } : state)
      )
      return true
    } catch {
      return false
    }
  }
  if (confirmed && cache()) {
    try {
      localStorage.removeItem(flag)
    } catch {}
  }
  let timer,
    pending,
    writing = false,
    retries = 0,
    disposed = false
  async function flush() {
    if (disposed || writing || !pending || platform.conflict || platform.uncertain || platform.saveBlocked)
      return
    writing = true
    clearTimeout(timer)
    const next = pending
    pending = null
    try {
      inFlight = Promise.resolve(write(next))
      await inFlight
      if (platform.server && !disposed) cache()
      retries = 0
    } catch {
      // A newer snapshot supersedes this one. Stop retrying an offline service after two retries.
      if (!pending) {
        pending = next
        retries++
      }
    } finally {
      writing = false
      if (pending && !disposed && retries <= 2) schedule()
    }
  }
  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(flush, 1700 * 2 ** retries)
  }
  function persist(immediate = false) {
    if (disposed || platform.conflict || platform.uncertain || platform.saveBlocked) return
    state.updated = Math.max(state.updated + 1, Date.now())
    cache()
    if (!write || platform.conflict) return
    pending = structuredClone(state)
    retries = 0
    if (immediate) flush()
    else schedule()
  }
  if (platform.server)
    platform.syncBeforeExit = async () => {
      await inFlight.catch(() => {})
      if (pending) await flush()
      return (
        !disposed &&
        !pending &&
        !writing &&
        !platform.conflict &&
        !platform.uncertain &&
        !platform.saveBlocked
      )
    }
  if (platform.withdraw) {
    platform.transfer = async () => {
      await inFlight.catch(() => {})
      if (pending) await flush()
      if (disposed || pending || writing || platform.conflict || platform.saveBlocked) return false
      const ok = await platform.withdraw(state)
      if (ok) cache()
      return ok
    }
  }
  window.addEventListener('pagehide', flush)
  const visibility = () => {
    if (document.hidden) flush()
  }
  document.addEventListener('visibilitychange', visibility)
  function dispose() {
    disposed = true
    clearTimeout(timer)
    window.removeEventListener('pagehide', flush)
    document.removeEventListener('visibilitychange', visibility)
  }
  return { state, persist, dispose, existing: !!(local || platform.remote) }
}
