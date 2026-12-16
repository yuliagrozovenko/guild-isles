import { catalog, ids } from '../src/product.js'

const fields = ['SHOP_SELLER', 'SHOP_SUPPORT', 'SHOP_REFUNDS', 'SHOP_PRIVACY', 'SHOP_TERMS']
export function hasSeller(env) {
  return fields.every((k) => typeof env[k] === 'string' && env[k].trim().length > 0)
}
const escape = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
export function shopPage(env, route = '/shop') {
  const section = {
    '/terms': [
      'Условия продажи',
      ['SHOP_TERMS', 'SHOP_SELLER', 'SHOP_REFUNDS', 'SHOP_SUPPORT'],
      'Оформление доступно только в профиле сайта. Перед заказом проверьте профиль и цену в магазине. Покупка появится после подтверждения от платёжной системы. Для повторной загрузки нажмите «Восстановить покупки» в том же профиле.',
    ],
    '/privacy': [
      'Данные и конфиденциальность',
      ['SHOP_PRIVACY', 'SHOP_SELLER', 'SHOP_SUPPORT'],
      'В гостевом режиме прогресс хранится на устройстве. Серверный профиль связывает партию и заказы с идентификатором пользователя. Внешний вход доступен после привязки и не переносит прогресс с игровых площадок.',
    ],
    '/support': [
      'Помощь и возвраты',
      ['SHOP_SUPPORT', 'SHOP_REFUNDS', 'SHOP_SELLER'],
      'Если покупка не появилась, сначала восстановите покупки в том же профиле. Для обращения укажите площадку, время, название товара и номер заказа. Не сообщайте личный код, пароль или данные карты.',
    ],
  }[route]
  const title = section?.[0] ?? 'Магазин сайта'
  const active = env.RK_MODE === 'live' && hasSeller(env) && env.STOP_NEW_SALES !== '1'
  const prices = active ? JSON.parse(env.RK_PRICES) : {}
  const goods = ids
    .filter((id) => !catalog[id].amount)
    .map((id) => {
      const item = catalog[id]
      return (
        '<li><b>' +
        item.name +
        '</b> · ' +
        (prices[id] ? prices[id] + ' ₽' : 'не продаётся') +
        '<br>' +
        item.description +
        '</li>'
      )
    })
    .join('')
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Острова гильдий · ${title}</title>
  <style>body{margin:3rem auto;max-width:40rem;padding:0 1rem;font:18px/1.5 system-ui;color:#123543;background:#fff8e6;overflow-wrap:anywhere}li{margin:1rem 0}a{color:#075b74}</style>
  <main><a href="/">← Острова гильдий</a><nav><a href="/shop">Магазин</a> · <a href="/terms">Условия</a> · <a href="/privacy">Конфиденциальность</a> · <a href="/support">Помощь</a></nav><h1>${title}</h1>
  <p>${active ? 'Оплата через Робокассу в игре.' : 'Новые продажи на сайте выключены.'} Все 500 карт доступны бесплатно.</p>
  ${section ? '<p>' + section[2] + '</p>' : '<ul>' + goods + '</ul>'}
  <p>Оформление действует бессрочно только в профиле сайта, в котором сделана покупка. Выдача после подтверждения от платёжной системы. Вернитесь в тот же профиль и нажмите «Восстановить покупки». Не сообщайте личный код службе поддержки.</p>
  ${(section?.[1] ?? fields).map((key) => '<h2>' + ['Продавец', 'Поддержка', 'Возвраты', 'Данные и конфиденциальность', 'Условия продажи'][fields.indexOf(key)] + '</h2><p>' + escape(env[key] || 'Данные ещё не опубликованы.') + '</p>').join('')}</main></html>`
}
