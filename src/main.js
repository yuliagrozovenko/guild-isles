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
  previewRoute,
  move,
  choose,
  winner,
  tide,
  buildCost,
  passage,
  cargoNames,
  cargoRules,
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
  help: '<p>Золотая звезда отмечает особый порт. Его бонус действует у текущего владельца. Победите, удерживая особый порт, и получите печать и 20 монет. Награду можно взять один раз на каждом этапе.</p><p>Займите большинство портов или вытесните соперника. Ваши порты отмечены цветом гильдии, соперник играет красными. Коричневые порты свободны.</p><p>Выберите свой порт, затем соседний по пунктиру. Можно нажать прямо на метку нужного порта. Повторный выбор исходного порта отменяет выделение. На клавиатуре переходите между кнопками клавишей Tab, для выбора используйте Enter или пробел. В режиме «Весь флот» в порту останется один корабль. Можно отправить половину флота. Свой порт получит подкрепление, в чужом силы вычитаются. Для захвата нужно численное преимущество.</p><p>Значок над соседним портом показывает результат сразу после прибытия, до ответа соперника. ✓ — захват, ↑ — подкрепление: число показывает, сколько кораблей останется в порту. ✕ — сколько кораблей не хватает для захвата. Метка ! означает, что сразу после вашего прибытия соперник заберёт этот порт. Число рядом с ! — ваш флот до ответа. Красный пунктир показывает, откуда придёт соперник. Нажмите «Весь флот», чтобы сравнить с отправкой половины.</p><p>После ответного хода каждый ваш порт строит указанное число кораблей. Обычная верфь стоит 4 корабля и даёт ещё один за ход. При пропуске соперник ходит как обычно.</p><p>После 22 ходов решает число портов, затем размер флота. При равенстве побеждает соперник. Бонусные звёзды дают за победу за 8 ходов и сохранение крепости.</p>',
}
const app = await session(options)
let s, selected, half, busy, animation
const sea = $('sea')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
function load(level, save) {
  animation?.cancel()
  $('ship').hidden = true
  s = archipelago(level, save)
  half = busy = false
  selected = s.turn === 1 ? 0 : undefined
  $('bay').textContent = chapters[chapter(level)]
  $('mission').textContent = `Этап ${level} · Займите ${s.goal} из ${s.ports.length}`
  sea.dataset.climate = String(chapter(level) % 4)
  $('land').innerHTML = s.ports
    .map(
      (p) =>
        `<button class="island" id="i${p.id}" data-id="${p.id}"><i style="background-position:${(p.kind % 2) * 100}% ${p.kind >= 2 ? 100 : 0}%"></i><b class="flag"></b><span class="rate"></span><span class="forecast" aria-hidden="true" hidden></span>${p.id === s.charter ? '<span class="charter-mark" aria-hidden="true">★</span>' : ''}</button>`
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
const forecasts = {
  capture: ['✓', 'Захват · останется '],
  aid: ['↑', 'Подкрепление · станет '],
  short: ['✕', 'Для захвата нужно ещё '],
}
function refresh() {
  document.documentElement.style.setProperty('--us', options.colors[app.skin])
  sea.classList.toggle('pearl', app.effect)
  $('ours').textContent = totals(s, 1).count
  $('theirs').textContent = totals(s, 2).count
  $('turn').textContent = Math.min(s.max, s.turn) + '/' + s.max
  const port = s.ports[selected]
  const counters = new Map()
  for (const p of s.ports) {
    const el = $('i' + p.id)
    const preview = !busy && previewRoute(s, selected, p.id, half)
    const badge = el.querySelector('.forecast')
    let outcome = ''
    badge.hidden = !preview
    if (preview) {
      const [symbol, description] = forecasts[preview.kind]
      outcome = description + preview.count
      if (preview.counter) {
        counters.set(p.id, preview.counter.from)
        outcome += '. Соперник заберёт порт в ответ. У него останется ' + preview.counter.count
      }
      badge.dataset.kind = preview.counter ? 'counter' : preview.kind
      badge.textContent = (preview.counter ? '!' : symbol) + ' ' + preview.count
      el.title = names[p.kind] + ' · ' + outcome
    } else {
      el.removeAttribute('title')
    }
    el.className = 'island is' + p.owner + (selected === p.id ? ' selected' : preview ? ' available' : '')
    if (p.owner === 1 && !preview) el.setAttribute('aria-pressed', !busy && selected === p.id)
    else el.removeAttribute('aria-pressed')
    el.classList.toggle('yard', p.built)
    el.querySelector('b').textContent = p.fleet
    el.querySelector('.rate').textContent = '+' + production(s, p)
    el.setAttribute(
      'aria-label',
      (p.id === s.charter ? cargoNames[s.cargo] + '. ' : '') +
        names[p.kind] +
        ', ' +
        ['нейтральный', 'ваш', 'соперника'][p.owner] +
        ', флот ' +
        p.fleet +
        ', прирост ' +
        production(s, p) +
        (outcome ? '. ' + outcome : '')
    )
  }
  for (const [a, b] of s.links) {
    const line = $('l' + a + '-' + b)
    line.classList.toggle('available', !!(!busy && port && crew(port) && (a === selected || b === selected)))
    line.classList.toggle('counter', counters.get(a) === b || counters.get(b) === a)
    line.classList.toggle('reverse', counters.get(a) === b)
  }
  $('half').textContent = half ? 'Половина' : 'Весь флот'
  $('half').disabled = busy || !port || crew(port) < 2
  const cost = port ? buildCost(s, port) : 4
  $('build').textContent = 'Верфь −' + cost
  $('build').disabled = busy || !port || port.built || port.fleet <= cost
  $('wait').disabled = busy
  $('rule').textContent = s.rule ? rules[s.rule] + ' · ' + effects[s.rule] : ''
  $('rule').textContent =
    '★ ' + cargoNames[s.cargo] + ' · ' + cargoRules[s.cargo] + (s.rule ? '  /  ' + $('rule').textContent : '')
  const hint = counters.size ? 'Порты с ! заберёт соперник' : 'Выберите порт по пунктиру'
  const msg =
    port && crew(port)
      ? `<strong>В поход · ${crew(port, half)}${passage(s, port) ? ' + ' + passage(s, port) : ''} ⚓</strong>${hint}`
      : port
        ? '<strong>Порт строит корабли</strong>Выберите другой порт или пропуск'
        : '<strong>Ваш ход</strong>Выберите свой порт'
  $('status').innerHTML = busy ? 'Флот в пути…' : msg
  $('half').setAttribute('aria-pressed', half)
}
async function cross(o, a) {
  if (!a || a.build) return
  if (!reducedMotion.matches) await sail(o, a)
  app.beep(o === 1 ? 74 : 55, 0.22, 'triangle', 0.11)
}
async function sail(o, a) {
  const ship = $('ship')
  ship.hidden = false
  ship.style.color = o === 1 ? 'var(--us)' : 'var(--red)'
  const point = (id) => ({ left: s.ports[id].pos.x + 'px', top: s.ports[id].pos.y + 'px' })
  const start = s.ports[a.from].pos,
    end = s.ports[a.to].pos
  const peak = Math.min(36, Math.hypot(start.x - end.x, start.y - end.y) * 0.19)
  ship.classList.toggle('gold', app.effect && o === 1)
  animation = ship.animate(
    [
      point(a.from),
      {
        left: (start.x + end.x) / 2 + 'px',
        top: (start.y + end.y) / 2 - peak + 'px',
        rotate: start.x > end.x ? '-12deg' : '12deg',
      },
      point(a.to),
    ],
    {
      duration: 460,
      easing: 'ease-in-out',
    }
  )
  if (!app.active) animation.pause()
  await animation.finished
  ship.hidden = true
}
function end() {
  const won = winner(s)
  if (!won) return false
  const turns = Math.min(s.max, s.turn)
  const score = won === 1 ? 1 + Number(turns <= 8) + Number(s.ports[0].owner === 1) : 0
  const seal = s.ports[s.charter].owner === 1
  app.finish(
    score,
    `Порты ${totals(s, 1).count} — ${totals(s, 2).count} · Ходов ${turns}` +
      (seal ? ' · ★ Порт удержан' : ''),
    seal
  )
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
      if (action && !reducedMotion.matches) {
        const el = $('i' + (action.to ?? action.from))
        el.querySelector('i').animate([{ scale: 1 }, { scale: 1.16 }, { scale: 1 }], { duration: 420 })
        el.querySelector('b').animate(
          [
            { translate: '0 -14px', opacity: 0.25 },
            { translate: '0 0', opacity: 1 },
          ],
          { duration: 360 }
        )
      }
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
    half = false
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
