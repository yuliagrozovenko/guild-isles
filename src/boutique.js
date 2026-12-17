import './boutique.css'
import { PRODUCT, EFFECT, UNIT, catalog, ids } from './product.js'
export function boutique({ sdk: p, save, actions, button, run, redraw, store }) {
  const buy = (id) =>
    run(async () => {
      let details = {}
      if (import.meta.env?.MODE === 'site' && p.web) {
        const mail = document.getElementById('receipt-mail')
        if (!mail?.checkValidity() || !document.getElementById('receipt-consent')?.checked)
          return 'Укажите почту для чека и подтвердите отправку'
        const codeSaved = document.getElementById('code-saved')?.checked === true
        if (!p.linked?.length && !codeSaved)
          return 'Сохраните личный код сайта или привяжите вход перед покупкой.'
        details = { email: mail.value, consent: true, codeSaved }
      }
      p.changed = false
      const ok = await p.buy(id, details)
      if (!ok)
        return p.changed
          ? 'Цена изменилась. Проверьте предложение заново.'
          : p.pending
            ? 'Ожидаем подтверждение. Нажмите «Восстановить покупки».'
            : 'Покупка не завершена'
      if (id === PRODUCT && 'skin' in save) save.skin = 4
      if (id === EFFECT) save.hideEffect = false
      store(true)
      return catalog[id].amount
        ? 'Запас пополнен. Переведите валюту в игру.'
        : 'Получено · ' + catalog[id].name
    })
  const primary = () => buy(PRODUCT)
  let body = ''
  if (import.meta.env?.MODE === 'site' && p.web) {
    if (p.authorized)
      body +=
        '<strong id="profile-label"></strong><small>Покупки действуют только в этом профиле сайта.</small>'
    if (p.code) {
      actions.reveal = () => {
        const el = document.getElementById('my-code')
        el.hidden = !el.hidden
        el.value = el.hidden ? '' : p.code
        if (!el.hidden) el.select()
      }

      body +=
        button('reveal', 'Личный код сайта', 'blue') +
        '<input id="my-code" aria-label="Личный код" readonly hidden><small>Код открывает доступ ко всему профилю. Сохраните его перед выходом и никому не сообщайте.</small>'
    } else if (!p.authorized) {
      actions.create = () =>
        run(async () => {
          await p.signIn(null, save)
          return 'Профиль создан'
        })
      actions.enter = () =>
        run(async () => {
          const code = document.getElementById('enter-code').value.trim()
          if (!code) return 'Введите код'
          await p.signIn(code)
          return 'Профиль загружен'
        })
      body +=
        '<small>Новый профиль получит копию гостевой партии. При входе в прежний профиль откроется его сохранение. Гостевой прогресс останется на устройстве.</small>' +
        button('create', 'Создать профиль сайта', 'blue') +
        '<input type="password" id="enter-code" autocomplete="off" placeholder="Личный код сайта" aria-label="Личный код сайта">' +
        button('enter', 'Загрузить профиль', 'blue')
    }
    const labels = { vk: 'VK ID', ok: 'ОК через VK ID', yandex: 'Яндекс ID' }
    if (p.authorize && (!p.authorized || p.code) && p.providers?.length) {
      body +=
        '<small>' +
        (p.code
          ? 'Привяжите вход к открытому профилю. Прогресс из других игр и платформ не переносится.'
          : 'Вход для ранее привязанного профиля сайта:') +
        '</small>'
      for (const provider of p.providers) {
        const source = provider === 'ok' ? 'vk' : provider
        const linked = p.linked?.includes(source)
        if (linked && provider === 'ok') continue
        const act = 'id-' + provider
        actions[act] = () =>
          run(async () => {
            if (p.syncBeforeExit && !(await p.syncBeforeExit()))
              return 'Не удалось сохранить партию. Повторите позже.'
            if (linked) {
              if (
                !confirm(
                  'Отвязать ' +
                    labels[provider] +
                    '? Сначала сохраните личный код. Остальные сеансы завершатся.'
                )
              )
                return 'Привязка сохранена.'
              await p.unlink(source)
            } else await p.authorize(provider)
          })
        body += button(
          act,
          (linked ? 'Отвязать ' : p.code ? 'Привязать ' : 'Войти · ') + labels[provider],
          'blue'
        )
      }
    }
    if (p.authorized || p.code) {
      actions.logout = () =>
        run(async () => {
          if (p.syncBeforeExit && !(await p.syncBeforeExit()) && !p.conflict)
            return 'Облако недоступно. Дождитесь сохранения.'
          await p.logout()
        })
      body += button('logout', 'Выйти из профиля', 'blue')
    }
    body += '<a href="/shop" rel="noopener noreferrer" target="_blank">Магазин сайта и условия</a>'
  }
  if (p.history?.length)
    body += '<details><summary>Последние заказы</summary><ol id="order-history"></ol></details>'
  if (p.test) body += '<strong>Тестовый магазин</strong>'
  if (Object.keys(p.offers || {}).length) body += '<small>Все уровни можно пройти без покупок.</small>'
  if (import.meta.env?.MODE === 'site' && p.web && Object.keys(p.offers || {}).length)
    body +=
      '<label>Эл. почта для чека<input id="receipt-mail" type="email" required maxlength="254"></label><label><input id="receipt-consent" type="checkbox"> Разрешаю передать почту Робокассе для чека</label>'
  if (import.meta.env?.MODE === 'site' && p.web && !p.linked?.length && Object.keys(p.offers || {}).length)
    body +=
      '<label><input id="code-saved" type="checkbox" required> Я сохранил личный код сайта для восстановления покупок</label>'
  if (p.effect || p.offers?.[EFFECT]) {
    const effect = catalog[EFFECT]
    body +=
      '<section class="signature"><svg viewBox="0 0 96 76" aria-hidden="true"><path d="M12 52H84L70 66H28ZM44 9V50H15Q35 33 44 9ZM53 13V46H78Q74 27 53 13Z"/><path d="M82 4V20M74 12H90M6 22V31M2 26H11"/></svg><div><strong>' +
      effect.name +
      '</strong><small>' +
      effect.description +
      ' · навсегда</small></div></section>'
    actions.effect = p.effect
      ? () => {
          save.hideEffect = !save.hideEffect
          store()
          redraw()
        }
      : () => buy(EFFECT)
    body += button(
      'effect',
      p.effect
        ? save.hideEffect
          ? 'Включить эффект'
          : 'Выключить эффект'
        : 'Получить · <span data-cost="' + EFFECT + '"></span>',
      'violet'
    )
  }
  const packs = ids.filter((id) => catalog[id].amount && p.offers?.[id])
  if (packs.length || p.reserve) {
    body += '<strong>Запас · ' + (p.reserve || 0) + ' ' + UNIT + '</strong>'
    if (p.reserve >= 100 && !p.conflict && (!p.pending || p.server || p.reserveVerified)) {
      actions.transfer = () =>
        run(async () =>
          (await p.transfer()) ? 'В игре +100 ' + UNIT : 'Перевод недоступен. Проверьте синхронизацию.'
        )
      body += button('transfer', 'Перевести 100 в игру', 'blue')
    } else if (p.reserve < 0)
      body += '<small>Возврат затронул потраченный запас. Обратитесь в поддержку.</small>'
    if (packs.length && p.reserve >= 0) {
      body += '<small>Разовые наборы. Перевод из запаса в игру по 100.</small><div class="packs">'
      for (const id of packs) {
        actions[id] = () => buy(id)
        body += button(id, '+' + catalog[id].amount + '<span data-cost="' + id + '"></span>', 'blue')
      }
      body += '</div>'
    }
  }
  if (['vk-paid', 'ok', 'ok-paid'].includes(import.meta.env?.MODE)) {
    for (const id of p.pendingItems || []) {
      body +=
        '<small role="status">«' +
        catalog[id].name +
        '»: ждём подтверждения площадки. Повторно платить не нужно. Нажмите «Восстановить покупки»; если статус не меняется, обратитесь в поддержку площадки.</small>'
    }
  }
  if (p.restore) {
    actions.restore = () =>
      run(async () =>
        (await p.restore(true)) ? 'Покупки проверены' : 'Проверка не завершена. Попробуйте позже.'
      )
    body += button('restore', 'Восстановить покупки', 'blue')
  }
  if (p.login && p.restore) body += '<small>Для покупок войдите с Яндекс ID через меню.</small>'
  if (p.pending) {
    if (p.orderStatus === 'credited')
      body += '<small>Валюта зачислена. Завершите сверку кнопкой «Восстановить покупки».</small>'
    body +=
      '<small role="status">Проверка не завершена. Нажмите «Восстановить покупки» перед новой оплатой.</small>'
    if (p.orderStatus)
      body += '<small>Если статус не меняется, обратитесь в поддержку площадки. Играть можно дальше.</small>'
  }
  if (p.conflict) body += '<small>Сеанс устарел. Перезапустите игру, чтобы получить облачную версию.</small>'
  function fill() {
    const profile = document.getElementById('profile-label')
    if (profile) profile.textContent = p.name
    const history = document.getElementById('order-history')
    if (history)
      for (const row of p.history) {
        if (!ids.includes(row.sku)) continue
        const li = document.createElement('li')
        li.textContent =
          new Date(row.created).toLocaleDateString('ru-RU') +
          ' · ' +
          catalog[row.sku].name +
          ' · ' +
          row.price +
          ' ' +
          (p.web ? '₽' : p.service === 'Одноклассники' ? 'ОК' : 'гол.') +
          ' · ' +
          ({ new: 'создан', paid: 'оплачен', refunded: 'возврат' }[row.status] || 'проверка')
        history.append(li)
      }
    for (const node of document.querySelectorAll('[data-cost], #price')) {
      const entry = p.offers?.[node.dataset.cost || PRODUCT]
      if (!entry) continue
      node.textContent = entry.price
      try {
        const icon = entry.getPriceCurrencyImage?.('small')
        if (icon) {
          const img = new Image()
          img.alt = ''
          img.src = icon
          node.append(img)
        }
      } catch {
        // Текст цены с валютой доступен и без иконки SDK.
      }
      if (p.pending || p.conflict) node.closest('button').disabled = true
    }
  }
  return { html: body ? '<div class="boutique">' + body + '</div>' : '', fill, primary }
}
