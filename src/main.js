import { chapter } from './campaign.js'
import './style.css'
import { $, session } from './session.js'
import {
  chapters,
  names,
  rules,
  effects,
  archipelago,
  snapshot,
  crew,
  arrival,
  move,
  choose,
  winner,
  tide,
  wind,
  production,
  totals,
} from './game.js'

const options = {
  title: 'Острова гильдий',
  map: 'Карта экспедиций',
  chapters,
  next: 'К следующей бухте',
  final: 'Владыка морей',
  success: 'Бухта ваша',
  loss: 'Бухта потеряна',
  immediate: true,
  shop: 'Вымпелы',
  coin: 'мон.',
  skinLabel: 'Цвет вашей гильдии',
  skins: ['Бирюза', 'Сапфир', 'Аметист', 'Малахит', 'Флаг адмирала'],
  colors: ['#009893', '#266ada', '#974db4', '#238a42', '#c17b11'],
  help: '<p>Займите большинство портов или вытесните соперника. Ваши порты отмечены цветом гильдии, соперник играет красными. Коричневые порты свободны.</p><p>Выберите свой порт, затем соседний по пунктиру. В порту останется один корабль. Можно отправить половину флота. Свой порт получит подкрепление, в чужом силы вычитаются. Для захвата нужно численное преимущество.</p><p>После ответного хода каждый ваш порт строит указанное число кораблей. Верфь стоит 4 корабля и даёт ещё один за ход. При пропуске соперник ходит как обычно.</p><p>После 22 ходов решает число портов, затем размер флота. При равенстве побеждает соперник. Бонусные звёзды дают за победу за 8 ходов и сохранение крепости.</p>',
}
const app = await session(options)
let s, selected, half, busy, animation
const sea = $('sea')
function load(level, save) {
  animation?.cancel()
  $('ship').hidden = true
  s = archipelago(level, save)
  half = busy = false
  selected = s.turn === 1 ? 0 : undefined
  $('bay').textContent = chapters[chapter(level)]
  $('mission').textContent = `Этап ${level} · Займите ${s.goal} из ${s.ports.length}`
  $('land').innerHTML = s.ports
    .map(
      (p) =>
        `<button class="island" id="i${p.id}" data-id="${p.id}"><i style="background-position:${(p.kind % 2) * 100}% ${p.kind >= 2 ? 100 : 0}%"></i><b class="flag"></b><span class="rate"></span></button>`
    )
    .join('')
  $('routes').innerHTML = s.links.map(([a, b]) => `<line id="l${a}-${b}"/>`).join('')
  layout()
  refresh()
}
function layout() {
  if (!s) return
  const w = sea.clientWidth,
    h = sea.clientHeight,
    vertical = h > w
  const [long, short] = vertical ? [h, w] : [w, h]
  const size = Math.max(42, Math.min(long * 0.19, short * (s.ports.length >= 9 ? 0.258 : 0.305), 220))
  sea.style.setProperty('--size', size + 'px')
  for (const p of s.ports) {
    const u = size * 0.55 + p.x * (long - size * 1.1),
      v = size * 0.57 + p.y * (short - size * 1.14)
    const [x, y] = vertical ? [v, u] : [u, v]
    p.pos = { x, y }
    const el = $('i' + p.id)
    el.style.top = y + 'px'
    el.style.left = x + 'px'
  }
  for (const [a, b] of s.links) {
    const l = $('l' + a + '-' + b)
    for (const k of ['x', 'y']) {
      l.setAttribute(k + '1', s.ports[a].pos[k])
      l.setAttribute(k + '2', s.ports[b].pos[k])
    }
  }
}
function refresh() {
  document.documentElement.style.setProperty('--us', options.colors[app.skin])
  $('ours').textContent = totals(s, 1).count
  $('theirs').textContent = totals(s, 2).count
  $('turn').textContent = Math.min(s.max, s.turn) + '/' + s.max
  const port = s.ports[selected]
  for (const p of s.ports) {
    const el = $('i' + p.id)
    el.className =
      'island is' +
      p.owner +
      (selected === p.id ? ' selected' : !busy && port?.adj.includes(p.id) && crew(port) ? ' available' : '')
    el.querySelector('b').textContent = p.fleet
    el.querySelector('.rate').textContent = '+' + production(s, p)
    el.setAttribute(
      'aria-label',
      names[p.kind] +
        ', ' +
        ['нейтральный', 'ваш', 'соперника'][p.owner] +
        ', флот ' +
        p.fleet +
        ', прирост ' +
        production(s, p)
    )
  }
  for (const [a, b] of s.links)
    $('l' + a + '-' + b).classList.toggle(
      'available',
      !!(!busy && port && crew(port) && (a === selected || b === selected))
    )
  $('half').textContent = half ? 'Половина' : 'Весь флот'
  $('half').disabled = busy || !port || crew(port) < 2
  $('build').disabled = busy || !port || port.built || port.fleet < 5
  $('wait').disabled = busy
  $('rule').textContent = s.rule ? rules[s.rule] + ' · ' + effects[s.rule] : ''
  const msg =
    port && crew(port)
      ? `<strong>В поход · ${crew(port, half)}${wind(s) ? ' + ' + wind(s) : ''} ⚓</strong>Выберите порт по пунктиру`
      : port
        ? '<strong>Порт строит корабли</strong>Выберите другой порт или пропуск'
        : '<strong>Ваш ход</strong>Выберите свой порт'
  $('status').innerHTML = busy ? 'Флот в пути…' : msg
  $('half').setAttribute('aria-pressed', half)
  for (const p of s.ports) {
    const el = $('i' + p.id)
    if (!el.classList.contains('available')) {
      el.removeAttribute('title')
      continue
    }
    const fleet = crew(port, half) + wind(s)
    const result = arrival(1, p, fleet)
    const outcome =
      result.owner !== 1
        ? 'Для захвата нужно ещё ' + (result.fleet + 1)
        : (p.owner === 1 ? 'Подкрепление · ' : 'Захват · останется ') + result.fleet
    el.title = names[p.kind] + ' · ' + outcome
  }
}
async function cross(o, a) {
  if (!a || a.build) return
  const ship = $('ship')
  ship.hidden = false
  ship.style.color = o === 1 ? 'var(--us)' : 'var(--red)'
  const point = (id) => ({ left: s.ports[id].pos.x + 'px', top: s.ports[id].pos.y + 'px' })
  animation = ship.animate([point(a.from), point(a.to)], {
    duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 20 : 460,
    easing: 'ease-in-out',
  })
  if (!app.active) animation.pause()
  await animation.finished
  ship.hidden = true
  app.beep(o === 1 ? 74 : 55, 0.22, 'triangle', 0.11)
}
function end() {
  const won = winner(s)
  if (!won) return false
  const turns = Math.min(s.max, s.turn)
  const score = won === 1 ? 1 + Number(turns <= 8) + Number(s.ports[0].owner === 1) : 0
  app.finish(score, `Порты ${totals(s, 1).count} — ${totals(s, 2).count} · Ходов ${turns}`)
  return true
}
async function turn(a) {
  const current = s
  busy = true
  refresh()
  try {
    for (const o of [1, 2]) {
      const action = o === 1 ? a : choose(s)
      await cross(o, action)
      if (current !== s) return
      if (!move(s, o, action)) break
      selected = undefined
      refresh()
      if (end()) return
    }
    tide(s)
    if (end()) return
    half = busy = false
    app.data.run = snapshot(s)
    app.save()
    refresh()
  } catch (err) {
    if (err.name !== 'AbortError') throw err
  }
}
$('land').onclick = (e) => {
  const el = e.target.closest('button')
  if (!app.active || busy || !el) return
  const p = s.ports[Number(el.dataset.id)],
    port = s.ports[selected]
  if (selected === p.id) {
    selected = undefined
    refresh()
    return
  }
  if (port?.adj.includes(p.id) && crew(port)) {
    turn({ from: selected, to: p.id, half })
  } else if (p.owner === 1) {
    selected = p.id
    half = false
    refresh()
    app.beep(67)
  } else
    $('status').textContent = port
      ? 'Нужен прямой маршрут и хотя бы два корабля'
      : 'Сначала выберите свой порт'
}
$('half').onclick = () => {
  half = !half
  refresh()
}
$('wait').onclick = () => turn(null)
$('build').onclick = () => turn({ from: selected, build: true })
new ResizeObserver(layout).observe(sea)
app.attach({
  load,
  refresh,
  focus(on) {
    if (on && animation?.playState === 'paused') animation.play()
    if (!on && animation?.playState === 'running') animation.pause()
  },
})
