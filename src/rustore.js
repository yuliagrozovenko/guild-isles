import { SAVE_KEY, LEGACY_SAVE_KEY } from './platform.js'
import { fresh, readSave } from './campaign.js'
import { EFFECT, PRODUCT, catalog, ids } from './product.js'

const demo = import.meta.env?.MODE === 'rustore-demo'
const key = (sdk) => SAVE_KEY + ':' + sdk.identity

export function connect(hold) {
  return {
    identity: demo ? 'rustore_demo' : 'rustore',
    service: demo ? 'Демо без оплаты' : null,
    product: demo,
    gameplay() {},
    ready() {
      const modal = document.getElementById('modal')
      const menu = () => document.getElementById('menu').click()
      // В Android WebView title подменял число в дереве доступности.
      // Дублируем именно отображаемый счётчик, не вычисляя правила игры заново.
      const turn = document.getElementById('turn')
      turn.setAttribute('role', 'status')
      const announce = () => turn.setAttribute('aria-label', 'Ход ' + turn.textContent)
      new MutationObserver(announce).observe(turn, { childList: true, characterData: true, subtree: true })
      announce()
      // Только входящие события приложения. Доступа из страницы к Java нет.
      window.guildAndroid = {
        pause(hidden) {
          if (hidden && !modal.open) menu()
          hold('android', hidden)
        },
        back() {
          if (modal.inert) return true
          if (!modal.open) menu()
          else if (modal.querySelector('[data-act=play],[data-act=again]')) return false
          else modal.dispatchEvent(new Event('cancel', { cancelable: true }))
          return true
        },
      }
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && !modal.open) menu()
      })
    },
  }
}

function rights(sdk, state) {
  sdk.premium = demo && state.demoFlag === true
  sdk.effect = demo && state.demoFleet === true
}

export function storage(sdk) {
  let state
  try {
    const raw = localStorage.getItem(key(sdk)) ?? localStorage.getItem(LEGACY_SAVE_KEY + ':' + sdk.identity)
    state = raw === null ? fresh() : readSave(raw)
  } catch {
    // Не затираем неизвестный снимок, даже если доступ вернётся в этой партии.
  }
  if (!state) {
    sdk.saveBlocked = true
    state = fresh()
  }
  rights(sdk, state)
  return {
    state,
    persist() {
      if (sdk.saveBlocked) return
      state.updated = Date.now()
      try {
        localStorage.setItem(key(sdk), JSON.stringify(state))
      } catch {
        sdk.saveBlocked = true
      }
    },
  }
}

// Изолированная локальная примерка. Не квитанция магазина и не платёжная интеграция.
export function preview(sdk, save, id) {
  if (sdk.saveBlocked || sdk.identity !== 'rustore_demo' || !ids.includes(id)) return false
  const next = { ...save, updated: Date.now() }
  if (id === PRODUCT) {
    if (save.demoFlag === true) return false
    next.demoFlag = true
    next.skin = 4
  } else if (id === EFFECT) {
    if (save.demoFleet === true) return false
    next.demoFleet = true
    next.hideEffect = false
  } else {
    next.credits += catalog[id].amount
    if (!Number.isSafeInteger(next.credits)) return false
  }
  try {
    // Монеты и отметка о выдаче сохраняются одной операцией до изменения интерфейса.
    localStorage.setItem(key(sdk), JSON.stringify(next))
  } catch {
    sdk.saveBlocked = true
    return false
  }
  Object.assign(save, next)
  rights(sdk, save)
  return true
}

export function boutique({ sdk, save, actions, button, run, redraw, store }) {
  if (!demo) return { html: '', fill() {} }
  let selected
  function select(id) {
    selected = id
    const box = document.getElementById('preview')
    box.innerHTML =
      '<p>Примерить «' +
      catalog[id].name +
      '»? Демо, без списаний.</p>' +
      button('confirm', 'Применить в демо', 'primary') +
      button('cancel', 'Отмена')
    box.querySelector('[data-act=cancel]').focus()
    box.scrollIntoView({ block: 'center' })
  }
  actions.cancel = redraw
  actions.confirm = () => {
    if (!selected) return
    const id = selected
    selected = null
    run(async () =>
      preview(sdk, save, id)
        ? 'Демо · ' + catalog[id].name + ' · без списаний'
        : 'Не удалось сохранить. Ничего не начислено.'
    )
  }
  let html = '<div id="preview"><p>Демо · только на этом устройстве. Денег не списываем.</p>'
  for (const id of ids) {
    if (id === PRODUCT) continue
    if (id === EFFECT && sdk.effect) {
      actions.toggle = () => {
        save.hideEffect = !save.hideEffect
        store()
        redraw()
      }
      html += button('toggle', 'Жемчужный флот: ' + (save.hideEffect ? 'выкл.' : 'вкл.'))
      continue
    }
    actions[id] = () => select(id)
    html += button(id, catalog[id].name + ' · демо')
  }
  return {
    html: html + '</div>',
    primary: () => select(PRODUCT),
    fill() {
      const price = document.getElementById('price')
      if (price) price.textContent = 'Демо'
    },
  }
}
