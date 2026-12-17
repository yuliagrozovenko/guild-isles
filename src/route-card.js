import { button } from './session.js'

const ownership = ['Нейтральный порт', 'Ваш порт', 'Порт соперника']
const sign = (number) => (number < 0 ? '−' + -number : '+' + number)
const chooseFleet = (id, text, selected) =>
  `<button data-act="${id}" aria-pressed="${selected}">${text}</button>`
// Карточка выводит уже рассчитанный прогноз. Здесь нельзя заново разыгрывать ответ соперника.
export function routeCard(path, report, half, canSplit) {
  const heading = `<div class="route-card"><p class="route-path">${path}</p>`
  if (report.closed)
    return (
      heading +
      '<p>Мель закрыта. Маршрут откроется после этого хода.</p>' +
      button('discard', 'Назад') +
      '</div>'
    )
  const { sent, home, power, breeze, harbor, terrain, minimum, before, after, counter, missing } = report
  const fleet = canSplit
    ? '<div class="route-size" role="group" aria-label="Размер эскадры">' +
      chooseFleet('full', 'Весь флот', !half) +
      chooseFleet('split', 'Половина', half) +
      '</div>'
    : ''
  const notes = [
    breeze && 'Ветер ' + sign(breeze),
    harbor && 'Почтовый маяк ' + sign(harbor),
    terrain.kind === 'reef' && 'Рифы ' + sign(terrain.bonus),
    terrain.kind === 'current' && (terrain.bonus ? 'По течению +2' : 'Против течения +0'),
    terrain.kind === 'shoal' && 'Мель открыта',
    minimum && 'Доплывёт минимум 1',
    before.wall && 'Защита стены +' + before.wall,
  ].filter(Boolean)
  return (
    heading +
    fleet +
    `<dl class="route-numbers">
      <dt>Отправится</dt><dd>${sent}</dd>
      <dt>Останется дома</dt><dd>${home}</dd>
      <dt>Дойдёт до порта</dt><dd>${power}</dd>
      <dt>Флот у цели сейчас</dt><dd>${before.fleet}</dd>
    </dl>` +
    (notes.length ? `<p class="route-modifiers">${notes.join(' · ')}</p>` : '') +
    `<div class="route-outcome"><strong>${ownership[after.owner]} · флот ${after.fleet}</strong>
      <small>При прибытии, до ответа и пополнения</small></div>` +
    (counter !== null
      ? `<p class="route-risk">Соперник отобьёт порт: у него останется ${counter}.</p>`
      : missing
        ? `<p class="route-risk">Для захвата не хватает: ${missing}.</p>`
        : '') +
    (report.loss
      ? `<p class="route-risk">⚠ ${report.loss} будет потеряна. Испытание закончится поражением.</p>`
      : '') +
    '<div class="route-actions">' +
    button('discard', 'Отмена') +
    button('sail', 'Отправить', 'primary') +
    '</div></div>'
  )
}
