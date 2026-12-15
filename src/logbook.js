import { names } from './game.js'

// Только фактически состоявшиеся фазы текущей партии. В журнале нет
// обратного пути в игру: ни move(), ни повторного расчёта решений соперника.
export function startLog(board) {
  const frames = []
  const chart = board.ports.map(({ id, kind, label, x, y }) => ({
    label: label ?? names[kind] + ' №' + (id + 1),
    x: Math.round(26 + 300 * x),
    y: Math.round(26 + 118 * y),
  }))
  const links = board.links.map(([a, b]) => line(chart[a], chart[b])).join('')
  function record(phase, action) {
    frames.push({
      phase,
      turn: board.turn - (phase === 'tide' ? 1 : 0),
      action: action ? { ...action } : null,
      ports: board.ports.map(({ owner, fleet, built }) => ({ owner, fleet, built })),
    })
  }
  record('start')
  return { frames, chart, links, record }
}

function line(a, b, attrs = '') {
  return `<path d="M${a.x} ${a.y}L${b.x} ${b.y}" ${attrs}/>`
}

const sides = ['свободный', 'ваш', 'соперника']
const phases = { start: 'Начало записи', 1: 'Ваш манёвр', 2: 'Ответ соперника', tide: 'Пополнение' }
const total = (ports, side) => ports.reduce((count, p) => count + (p.owner === side ? p.fleet : 0), 0)

export function logEntry({ frames, chart }, index) {
  const { phase, turn, action, ports } = frames[index]
  const heading = `Ход ${turn} · ${phases[phase]}`
  const previous = frames[index - 1]?.ports
  if (!previous)
    return { heading, description: turn === 1 ? 'Стартовая расстановка' : 'После продолжения партии' }
  if (phase === 'tide') {
    const added = (o) => total(ports, o) - total(previous, o)
    return { heading, description: `Ваш флот +${added(1)} · Соперник +${added(2)}` }
  }
  if (!action) return { heading, description: 'Пропуск хода' }
  const { from, to, build } = action
  const sent = previous[from].fleet - ports[from].fleet
  if (build) return { heading, description: `Верфь · ${chart[from].label} · −${sent}` }
  const result =
    previous[to].owner === phase ? 'Подкрепление' : ports[to].owner === phase ? 'Захват' : 'Без захвата'
  return {
    heading,
    description: `${result} · ${chart[from].label} → ${chart[to].label} · отправлено ${sent}`,
  }
}

function drawChart({ chart, links, frames }, index) {
  const { action, ports, phase } = frames[index]
  const from = chart[action?.from]
  const to = chart[action?.to]
  let route = ''
  if (to) {
    const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
    const middle = `${(from.x + to.x) / 2} ${(from.y + to.y) / 2}`
    route =
      line(from, to, 'class="log-route" pathLength="1"') +
      `<g transform="translate(${middle}) rotate(${angle})"><path class="log-arrow" d="M-5 -6L5 0L-5 6L-2 0Z"/></g>`
  }
  const labels = ports.map(
    (p, i) => `${chart[i].label}, ${sides[p.owner]}, флот ${p.fleet}${p.built ? ', верфь' : ''}`
  )
  const pins = ports
    .map((p, i) => {
      const point = chart[i]
      const target =
        point === (to || from) || (phase === 'tide' && frames[index - 1].ports[i].fleet !== p.fleet)
      const pulse = target ? '<circle class="log-pulse" r="21"/>' : ''
      const fort =
        p.owner === 2 ? '<rect x="-16" y="-16" width="32" height="32" rx="6"/>' : '<circle r="17"/>'
      const dock = p.built ? '<path class="log-dock" d="M-6 14L0 9 6 14 0 19Z"/>' : ''
      return `<g class="pin-${p.owner}" transform="translate(${point.x} ${point.y})">${pulse}${fort}${dock}<text y="6">${p.fleet}</text></g>`
    })
    .join('')
  return `<svg viewBox="0 0 352 170" role="img" aria-label="${labels.join('; ')}"><g class="log-links">${links}</g>${route}${pins}</svg>`
}

export const logPanel = `<div class="log-book">
  <div class="log-map"></div>
  <div class="log-info">
    <div class="log-fleets"></div>
    <div class="log-report" aria-live="polite" aria-atomic="true"></div>
    <div class="log-nav">
      <button aria-label="Предыдущая запись">‹</button>
      <input type="range" aria-label="Записи партии" min="0" step="1">
      <button aria-label="Следующая запись">›</button>
    </div>
  </div>
</div>`

export function bindLog(modal, book) {
  const range = modal.querySelector('.log-nav input')
  const [prev, next] = modal.querySelectorAll('.log-nav button')
  const last = book.frames.length - 1
  range.max = last
  function render(index) {
    const { heading, description } = logEntry(book, index)
    const { ports } = book.frames[index]
    range.value = index
    range.setAttribute('aria-valuetext', `${index + 1} из ${last + 1}. ${heading}`)
    modal.querySelector('.log-report').innerHTML = `<strong>${heading}</strong><span>${description}</span>`
    modal.querySelector('.log-map').innerHTML = drawChart(book, index)
    modal.querySelector('.log-fleets').innerHTML =
      `<b>● Вы · ${total(ports, 1)}</b><span>${index + 1} / ${last + 1}</span><b>■ Соперник · ${total(ports, 2)}</b>`
    if ((!index && prev === document.activeElement) || (index === last && next === document.activeElement))
      range.focus()
    prev.disabled = !index
    next.disabled = index === last
  }
  prev.onclick = () => render(range.valueAsNumber - 1)
  next.onclick = () => render(range.valueAsNumber + 1)
  range.oninput = () => render(range.valueAsNumber)
  render(last)
  range.focus({ preventScroll: true })
}
