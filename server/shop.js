import { catalog, ids } from '../src/product.js'

const fields = ['SHOP_SELLER', 'SHOP_SUPPORT', 'SHOP_REFUNDS', 'SHOP_PRIVACY', 'SHOP_TERMS']
export function hasSeller(env) {
  return fields.every((k) => typeof env[k] === 'string' && env[k].trim().length > 0)
}
const escape = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
export function shopPage(env) {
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
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Острова гильдий · Магазин сайта</title>
  <style>body{margin:3rem auto;max-width:40rem;padding:0 1rem;font:18px/1.5 system-ui;color:#123543;background:#fff8e6;overflow-wrap:anywhere}li{margin:1rem 0}a{color:#075b74}</style>
  <main><a href="/">← Острова гильдий</a><h1>Магазин сайта</h1>
  <p>${active ? 'Оплата через Робокассу в игре.' : 'Новые продажи на сайте выключены.'} Все 500 карт доступны бесплатно.</p>
  <ul>${goods}</ul>
  <p>Оформление действует бессрочно только в профиле сайта, в котором сделана покупка. Выдача после подтверждения от платёжной системы. Вернитесь в тот же профиль и нажмите «Восстановить покупки». Не сообщайте личный код службе поддержки.</p>
  ${fields.map((key, i) => '<h2>' + ['Продавец', 'Поддержка', 'Возвраты', 'Данные и конфиденциальность', 'Условия продажи'][i] + '</h2><p>' + escape(env[key] || 'Данные ещё не опубликованы.') + '</p>').join('')}</main></html>`
}
