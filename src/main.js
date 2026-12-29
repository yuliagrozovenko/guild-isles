import { chapter, LEGACY_LEVELS } from './campaign.js'
import { expeditionTips } from './expedition.js'
import { portArt, laneArt, portPulse, shield } from './port-art.js'
import { routeCard } from './route-card.js'
import { forecastCache } from './route-cache.js'
import './style.css'
import './expedition.css'
import './route-card.css'
import './trial.css'
import './logbook.css'
import { startLog } from './logbook.js'
import { $, session } from './session.js'
import {
  chapters,
  names,
  rules,
  effects,
  archipelago,
  beaconTrial,
  trialStatus,
  snapshot,
  crew,
  routeReport,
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
  lane,
  openLane,
  course,
  supply,
} from './game.js'

const options = {
  title: 'Острова гильдий',
  map: 'Карта экспедиций',
  chapters,
  tips: [...Array(chapter(LEGACY_LEVELS) + 1), ...expeditionTips],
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
  help:
    '<div class="sailing-guide">' +
    [
      [
        'Первый ход',
        'Выберите свой порт, затем соседний по пунктиру. На старте крепость уже выбрана. Для первого хода сразу нажмите на доступный соседний порт. Красные порты принадлежат сопернику, коричневые свободны. Можно отправить половину флота или весь, кроме одного корабля. Нажмите свой порт повторно для отмены. С клавиатуры: Tab для перехода, Enter или пробел для выбора.',
      ],
      [
        'Разведка и прогноз',
        'Прогноз до ответа соперника: ✓ — захват, ↑ — подкрепление, ✕ — не хватает кораблей, ! — порт будет отбит. Красный пунктир идёт от флота соперника. Чтобы сначала сравнить варианты, нажмите кнопку с глазом «Разведка» и выберите соседний порт. Можно также удержать порт и отпустить. Выберите размер флота в карточке. Ход начнётся только после «Отправить». Escape или «Отмена» вернут на карту.',
      ],
      [
        'Цель бухты и награды',
        'Золотая звезда отмечает особый порт. Его бонус действует у владельца. Победите, удерживая его, и получите печать и 20 монет. Награда выдаётся один раз на каждом этапе. На карте с маяками нужно держать два или три сигнала (◆ и ★). При штурме нужно взять чужую крепость. Для снабжения соедините крепость со всеми отмеченными портами цепью своих портов, выделенной бирюзой. Мели цепь не прерывают. На этих картах цель нужно выполнить до конца последнего хода.',
      ],
      [
        'Верфь и конец хода',
        'После ответа соперника порты строят корабли. Обычная верфь стоит четыре и даёт ещё один за ход. В обычной битве к концу срока решает число портов, затем размер флота. Бонусные звёзды дают за быструю победу и сохранение крепости.',
      ],
      [
        'Рифы, течения и мели',
        'На новых картах рифы отнимают два корабля (хотя бы один доплывёт). По стрелке течения прибавляются два. Мели открыты на нечётных ходах. Стена поглощает два попадания, пока есть гарнизон.',
      ],
      [
        'Бортовой журнал',
        'После первого хода откройте «Бортовой журнал» в меню или на экране итога. Листайте записи стрелками или ползунком. На схеме круги обозначают ваши порты, квадраты — чужие, пунктир — свободные. Ромб отмечает верфь. Запись ведётся с момента открытия карты и не отменяет ход.',
      ],
    ]
      .map(
        ([heading, text], i) =>
          `<details${i === 0 ? ' open' : ''}><summary>${heading}</summary><p>${text}</p></details>`
      )
      .join('') +
    '</div>',
}
const app = await session(options)
let s, book, selected, half, busy, animation, inspecting, press, release
const sea = $('sea')
const land = $('land')
const previews = forecastCache()
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const flourishes = new Set()
const routeNames = {
  reef: 'Рифы · −2 корабля в пути',
  current: 'Течение · +2 по стрелке',
  shoal: 'Мели открыты на нечётных ходах',
}
const task = (s) =>
  s.mode === 'beacons'
    ? 'Зажгите ' + s.signals + ' маяка'
    : s.mode === 'fort'
      ? 'Займите чужой форт'
      : s.mode === 'supply'
        ? 'Свяжите крепость с ' + (s.marks.length ? '★ и ◆' : '★')
        : 'Займите ' + s.goal + ' из ' + s.ports.length
function decorate(id, kind) {
  if (reducedMotion.matches) return
  for (const effect of portPulse($('i' + id), kind)) {
    flourishes.add(effect)
    if (!app.active) effect.pause()
    effect.finished.then(
      () => flourishes.delete(effect),
      () => flourishes.delete(effect)
    )
  }
}
function load(board) {
  animation?.cancel()
  for (const effect of flourishes) effect.cancel()
  $('ship').hidden = true
  s = board
  book = startLog(board)
  const { level } = s
  half = busy = inspecting = false
  press = release = null
  selected = s.turn === 1 ? 0 : undefined
  $('bay').textContent = s.trial ? 'Два маяка' : chapters[chapter(level)]
  $('mission').textContent = s.trial ? 'Зажгите оба за 6 ходов' : `Этап ${level} · ${task(s)}`
  $('turn').title = s.trial
    ? 'Пропуск и верфь тоже расходуют ход'
    : 'Звезда за скорость: победа не позже хода ' + (s.starTurns || 8)
  sea.dataset.climate = s.trial ? '3' : String(chapter(level) % 4)
  sea.classList.toggle('charted', s.trial || level > LEGACY_LEVELS)
  sea.classList.toggle('trial', !!s.trial)
  if (s.trial)
    $('rule').innerHTML = `◆ Маяки <span id="lit"></span>/2 · ${shield} Сохраните крепость и гавань`
  land.innerHTML = s.ports
    .map(
      (p) =>
        `<button class="island" id="i${p.id}" data-id="${p.id}"><i style="background-position:${(p.kind % 2) * 100}% ${p.kind >= 2 ? 100 : 0}%"></i>${portArt(p)}<b class="flag"></b><span class="rate"></span><span class="forecast" aria-hidden="true" hidden></span>${
          p.home
            ? '<span class="charter-mark home" aria-hidden="true">' + shield + '</span>'
            : p.id === s.charter
              ? '<span class="charter-mark" aria-hidden="true">★</span>'
              : s.marks?.includes(p.id)
                ? '<span class="charter-mark signal" aria-hidden="true">◆</span>'
                : ''
        }</button>`
    )
    .join('')
  $('routes').innerHTML =
    s.links.map(([a, b]) => `<line id="l${a}-${b}"/>`).join('') +
    s.links
      .filter(([a, b]) => lane(s, a, b))
      .map(([a, b]) => laneArt(a + '-' + b, lane(s, a, b).kind))
      .join('')
  // Цель и правила могут изменить высоту поля прямо при смене карты.
  refresh()
  layout()
}
function layout() {
  if (!s) return
  const w = sea.clientWidth,
    h = sea.clientHeight,
    vertical = h > w
  const [long, short] = vertical ? [h, w] : [w, h]
  // На тесном поле для трёх рядов важнее зазор между подписями,
  // чем дополнительные 5% воды у краёв карты экспедиции.
  const dense = short < 170 && s.columns && s.ports.some((p) => p.y < 0.1)
  const scale = s.columns === 6 ? 0.146 : 0.19
  // При повороте поля неровность столбцов становится вертикальной.
  // Ограничиваем сдвиг каждой строки половиной свободного места,
  // чтобы нижнее число и верхняя метка соседей не пересекались.
  const intervals = s.trial ? 3 : (s.columns ?? 5) - 1
  const gap = 8
  const cap = vertical ? (long - intervals * gap) / (intervals + 1.1) : 220
  const size = Math.max(42, Math.min(long * scale, short * (s.ports.length >= 9 ? 0.258 : 0.305), cap, 220))
  const span = long - size * 1.1
  const slack = Math.max(0, (span / intervals - size - gap) / 2)
  sea.style.setProperty('--size', size + 'px')
  for (const p of s.ports) {
    const center = (Math.round(p.x * intervals) / intervals) * span
    const row = vertical ? Math.max(center - slack, Math.min(center + slack, p.x * span)) : p.x * span
    const u = size * 0.55 + row
    const v = dense
      ? size / 2 + ((p.y - 0.05) / 0.9) * (short - size)
      : size * 0.57 + p.y * (short - size * 1.14)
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
    const mark = $('mark-' + a + '-' + b)
    if (mark) {
      const { x, y } = s.ports[a].pos
      const end = s.ports[b].pos
      const route = lane(s, a, b)
      const angle =
        route.kind === 'current'
          ? (Math.atan2(end.y - y, end.x - x) * 180) / Math.PI + (route.from === a ? 0 : 180)
          : 0
      mark.setAttribute('transform', `translate(${(x + end.x) / 2} ${(y + end.y) / 2}) rotate(${angle})`)
    }
  }
}
const forecasts = {
  capture: ['✓', 'Захват · останется '],
  aid: ['↑', 'Подкрепление · станет '],
  short: ['✕', 'Для захвата нужно ещё '],
}
// Переключение разведки не меняет гарнизоны. Не заменяем текстовые
// узлы и доступные имена портов там, где данные остались прежними.
function writeText(element, value) {
  if (element.textContent !== String(value)) element.textContent = value
}
function writeAttr(element, key, value) {
  if (element.getAttribute(key) !== String(value)) element.setAttribute(key, value)
}
function refresh() {
  document.documentElement.style.setProperty('--us', options.colors[app.skin])
  sea.classList.toggle('pearl', app.effect)
  writeText($('ours'), totals(s, 1).count)
  writeText($('theirs'), totals(s, 2).count)
  // Подсказка title не должна подменять число в дереве доступности WebView и браузера.
  const turn = Math.min(s.max, s.turn) + '/' + s.max
  writeText($('turn'), turn)
  writeAttr($('turn'), 'aria-label', 'Ход ' + turn)
  $('turn').classList.toggle('last-turn', !!s.trial && s.turn === s.max)
  const port = s.ports[selected]
  const counters = new Map()
  let homeAtRisk = false
  const chain = s.mode === 'supply' ? supply(s, 1) : null
  for (const p of s.ports) {
    const el = $('i' + p.id)
    const preview = !busy && previews.read(s, selected, p.id, half)
    const badge = el.querySelector('.forecast')
    let outcome = ''
    if (badge.hidden !== !preview) badge.hidden = !preview
    if (preview) {
      if (preview.kind === 'closed') {
        outcome = 'Мель закрыта. Откроется после этого хода'
        writeAttr(badge, 'data-kind', 'closed')
        writeText(badge, '≈')
      } else {
        const [symbol, description] = forecasts[preview.kind]
        outcome = description + preview.count
        if (preview.counter) {
          counters.set(p.id, preview.counter.from)
          outcome += '. Соперник заберёт порт в ответ. У него останется ' + preview.counter.count
        }
        writeAttr(badge, 'data-kind', preview.loss ? 'danger' : preview.counter ? 'counter' : preview.kind)
        writeText(badge, preview.loss ? '⚠' : (preview.counter ? '!' : symbol) + ' ' + preview.count)
        if (preview.loss) {
          outcome += '. ' + preview.loss + ' будет потеряна. Испытание проиграно'
          homeAtRisk = true
        }
        const route = lane(s, selected, p.id)
        if (route) outcome += '. ' + routeNames[route.kind]
      }
      writeAttr(el, 'title', (p.label ?? names[p.kind]) + ' · ' + outcome)
    } else if (p.label) {
      writeAttr(el, 'title', p.label)
    } else {
      el.removeAttribute('title')
    }
    writeAttr(
      el,
      'class',
      'island is' +
        p.owner +
        (selected === p.id ? ' selected' : preview && preview.kind !== 'closed' ? ' available' : '') +
        (p.built ? ' yard' : '')
    )
    if (p.owner === 1 && (!preview || preview.kind === 'closed'))
      writeAttr(el, 'aria-pressed', !busy && selected === p.id)
    else el.removeAttribute('aria-pressed')
    if (inspecting && preview) writeAttr(el, 'aria-haspopup', 'dialog')
    else el.removeAttribute('aria-haspopup')
    const gain = production(s, p)
    writeText(el.querySelector('b'), p.fleet)
    writeText(el.querySelector('.rate'), '+' + gain)
    writeAttr(
      el,
      'aria-label',
      (p.id === s.charter ? cargoNames[s.cargo] + '. ' : '') +
        (s.marks?.includes(p.id) ? (s.mode === 'supply' ? 'Порт снабжения. ' : 'Сигнальный маяк. ') : '') +
        (p.home ? 'Родной порт. ' : '') +
        (p.label ?? names[p.kind]) +
        ', ' +
        ['нейтральный', 'ваш', 'соперника'][p.owner] +
        ', флот ' +
        p.fleet +
        ', прирост ' +
        gain +
        (p.wall ? '. Стена · поглощает два попадания, пока есть гарнизон' : '') +
        (chain?.has(p.id) ? '. В цепи снабжения' : '') +
        (outcome ? '. ' + outcome : '')
    )
  }
  for (const [a, b] of s.links) {
    const line = $('l' + a + '-' + b)
    const route = lane(s, a, b)
    const open = openLane(s, route)
    line.classList.toggle(
      'available',
      !!(!busy && open && port && crew(port) && (a === selected || b === selected))
    )
    line.classList.toggle('counter', counters.get(a) === b || counters.get(b) === a)
    line.classList.toggle('reverse', counters.get(a) === b)
    line.classList.toggle('closed', !open)
    line.classList.toggle('supply', !!(chain?.has(a) && chain?.has(b)))
    if (route) {
      writeAttr(line, 'data-lane', route.kind)
      $('mark-' + a + '-' + b).classList.toggle('closed', !open)
    }
  }
  writeText($('half'), half ? 'Половина' : 'Весь флот')
  $('half').disabled = busy || !port || crew(port) < 2
  const cost = port ? buildCost(s, port) : 4
  writeText($('build'), 'Верфь −' + cost)
  $('build').disabled = busy || !port || port.built || port.fleet <= cost
  $('wait').disabled = busy
  $('inspect').disabled = busy || !port || !crew(port)
  $('inspect').setAttribute('aria-pressed', inspecting)
  if (s.trial) {
    writeText($('lit'), trialStatus(s).lit)
  } else {
    const weather = s.rule ? (s.mode ? rules[s.rule] : rules[s.rule] + ' · ' + effects[s.rule]) : ''
    const terrain = [...new Set(Object.values(s.lanes || {}).map((route) => route.kind))]
    const seaState = terrain.map((kind) =>
      kind === 'shoal'
        ? '≈ Мели ' + (s.turn % 2 === 1 ? 'открыты' : 'закрыты')
        : kind === 'reef'
          ? '△ Рифы'
          : '→ Течение'
    )
    if (s.ports.some((p) => p.wall)) seaState.push('Стены +2')
    writeText(
      $('rule'),
      [
        '★ ' + cargoNames[s.cargo] + ' · ' + cargoRules[s.cargo],
        ...(s.mode === 'beacons'
          ? ['Сигналы ' + s.marks.filter((id) => s.ports[id].owner === 1).length + '/' + s.signals]
          : []),
        ...seaState,
        weather,
      ]
        .filter(Boolean)
        .join('  /  ')
    )
  }
  const hint = homeAtRisk
    ? '⚠ Потеря родного порта'
    : counters.size
      ? 'Порты с ! заберёт соперник'
      : 'Выберите порт по пунктиру'
  const msg =
    port && crew(port)
      ? `<strong>В поход · ${crew(port, half)}${passage(s, port) ? ' + ' + passage(s, port) : ''} ⚓</strong>${hint}`
      : port
        ? '<strong>Порт строит корабли</strong>Выберите другой порт или пропуск'
        : `<strong>${s.trial && s.turn === s.max ? 'Последний ход' : 'Ваш ход'}</strong>Выберите свой порт`
  $('status').innerHTML = busy
    ? 'Флот в пути…'
    : inspecting
      ? '<strong>Разведка</strong>Выберите порт. Ход не тратится'
      : msg
  $('half').setAttribute('aria-pressed', half)
}
async function cross(o, a) {
  if (!a || a.build) return
  app.cue('launch')
  if (!reducedMotion.matches) await sail(o, a)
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
  if (s.trial) {
    app.finishTrial(trialStatus(s), turns)
    return true
  }
  const score = won === 1 ? 1 + Number(turns <= (s.starTurns || 8)) + Number(s.ports[0].owner === 1) : 0
  const seal = s.ports[s.charter].owner === 1
  app.finish(
    score,
    `Порты ${totals(s, 1).count} — ${totals(s, 2).count} · Ходов ${turns}` +
      (s.mode && won === 1 ? ' · Скорость: до ' + s.starTurns : '') +
      (seal ? ' · ★ Порт удержан' : ''),
    seal
  )
  return true
}
async function turn(a) {
  const current = s
  inspecting = false
  busy = true
  refresh()
  try {
    for (const o of [1, 2]) {
      const action = o === 1 ? a : choose(s)
      await cross(o, action)
      // Пока шёл перелёт, могла начаться другая партия. Отложенный ход относится только к старой доске.
      if (current !== s) return
      const before = action && s.ports[action.to]?.owner
      if (!move(s, o, action)) break
      book.record(o, action)
      previews.clear()
      selected = undefined
      refresh()
      if (action) {
        const after = s.ports[action.to]?.owner
        const effect = action.build ? 'build' : before === o ? 'aid' : after === o ? 'capture' : 'blocked'
        if (!action.build && lane(s, action.from, action.to)?.kind === 'reef') app.cue('reef')
        app.cue(effect)
        decorate(action.to ?? action.from, effect)
      }
      if (end()) return
    }
    const amount = s.ports.map((p) => p.fleet)
    tide(s)
    book.record('tide')
    if (end()) return
    half = busy = false
    if (!s.trial) {
      app.data.run = snapshot(s)
      app.save()
    }
    refresh()
    for (const p of s.ports) if (p.fleet > amount[p.id]) decorate(p.id, 'tide')
  } catch (err) {
    if (err.name !== 'AbortError') throw err
  }
}
function inspectPort(to) {
  const board = s
  const from = selected
  const atTurn = s.turn
  let sendHalf = half
  const label = (id) =>
    (board.ports[id].label ?? names[board.ports[id].kind]) +
    (id === board.charter ? ' ★' : board.marks?.includes(id) ? ' ◆' : '')
  const show = (focus = 'discard') => {
    const report = routeReport(board, from, to, sendHalf, previews.read(board, from, to, sendHalf))
    if (!report) return
    app.inspect(
      routeCard(label(from) + ' → ' + label(to), report, sendHalf, crew(board.ports[from]) >= 2),
      {
        discard: () => $('i' + to)?.focus({ preventScroll: true }),
        full: () => {
          sendHalf = false
          show('full')
        },
        split: () => {
          sendHalf = true
          show('split')
        },
        sail: () => {
          app.resume()
          if (!app.active || busy || board !== s || atTurn !== s.turn || from !== selected) return
          if (s.ports[from]?.owner !== 1 || course(s, from, to, sendHalf)?.closed !== false) return
          turn({ from, to, half: sendHalf })
        },
      },
      focus
    )
  }
  show()
}
// Удержание лишь меняет смысл клика при отпускании. Таймер не открывает
// окно под пальцем, и отпускание никогда не подтверждает отправку.
land.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0 || !app.active || busy) return
  release = null
  press = {
    board: s,
    from: selected,
    target: event.target.closest('button'),
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    at: event.timeStamp,
  }
})
land.addEventListener('pointermove', (event) => {
  if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12)
    press.moved = true
})
land.addEventListener('pointerup', (event) => {
  if (press?.id !== event.pointerId) return
  release = { ...press, hold: event.timeStamp - press.at >= 500 }
  press = null
})
land.addEventListener('pointercancel', () => (press = release = null))
land.addEventListener('pointerleave', () => (press = null))
land.onclick = (e) => {
  const el = e.target.closest('button')
  const gesture =
    release &&
    e.detail > 0 &&
    release.target === el &&
    release.board === s &&
    release.from === selected &&
    release
  press = release = null
  if (!app.active || busy || !el || gesture?.moved) return
  const p = s.ports[Number(el.dataset.id)],
    port = s.ports[selected]
  if (selected === p.id) {
    selected = undefined
    half = inspecting = false
    refresh()
    return
  }
  const trip = port && course(s, port.id, p.id, half)
  if (trip && (inspecting || gesture?.hold)) {
    inspectPort(p.id)
  } else if (trip && !trip.closed) {
    turn({ from: selected, to: p.id, half })
  } else if (p.owner === 1) {
    selected = p.id
    half = inspecting = false
    refresh()
    app.cue('select')
  } else {
    if (trip?.closed) app.cue('shoal')
    $('status').textContent = port
      ? trip?.closed
        ? 'Мель закрыта. Откроется после этого хода'
        : 'Нужен прямой маршрут и хотя бы два корабля'
      : 'Сначала выберите свой порт'
  }
}
$('inspect').onclick = () => {
  if (!app.active || busy) return
  inspecting = !inspecting
  refresh()
}
$('half').onclick = () => {
  half = !half
  refresh()
}
$('wait').onclick = () => turn(null)
$('build').onclick = () => turn({ from: selected, build: true })
new ResizeObserver(layout).observe(sea)
app.attach({
  load: (level, save) => load(archipelago(level, save)),
  startTrial: () => load(beaconTrial()),
  get inTrial() {
    return s.trial
  },
  get journal() {
    return book.frames.length > 1 ? book : null
  },
  get moving() {
    return busy
  },
  refresh,
  focus(on) {
    if (!on) press = release = null
    sea.classList.toggle('paused', !on)
    if (on && animation?.playState === 'paused') {
      if (reducedMotion.matches) animation.finish()
      else animation.play()
    }
    if (!on && animation?.playState === 'running') animation.pause()
    for (const effect of flourishes) {
      if (on && effect.playState === 'paused') effect.play()
      if (!on && effect.playState === 'running') effect.pause()
    }
  },
})
reducedMotion.addEventListener('change', () => {
  if (!reducedMotion.matches) return
  for (const effect of flourishes) effect.cancel()
  if (app.active && animation?.playState === 'running') animation.finish()
})
