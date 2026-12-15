import { EXPEDITION_SIZE, LEGACY_LEVELS, random } from './campaign.js'

// Сценарии задают скелет пролива. Обязательные маршруты не удаляются, а мосты
// между ними открывают разные обходы. A — свой форт, последняя буква — чужой.
const charts = {
  pearl: [[1, 2, 1, 2, 1], 'AB AC BD CD DE DF EG FG', 'BC EF BE CF'],
  gulf: [[1, 2, 2, 2, 1], 'AB AC BD CE DF EG FH GH', 'BC DE FG BE CD DG EF'],
  gates: [[1, 2, 2, 2, 1], 'AB AC BD CD CE DF EG FH GH', 'BE DE FG DG EF BC'],
  hook: [[1, 2, 3, 2, 1], 'AB AC BD BE CE CF DG EH FH GI HI', 'BC DE EF EG GH BF CD'],
  crown: [[1, 3, 3, 3, 1], 'AB AC AD BE CF DG EH FI GJ HK IK JK', 'BC CD EF FG HI IJ BF KE CH DJ'],
  fan: [[1, 3, 2, 2, 1], 'AB AC AD BE CF DF EG FH GI HI', 'BC CD EF GH CE BG DH'],
  chain: [[1, 2, 1, 1, 2, 1], 'AB AC BD CD DE EF EG FH GH', 'BC FG BE CG DF DG'],
  bridge: [[1, 2, 2, 1, 2, 1], 'AB AC BD CE DF EF FG FH GI HI', 'BC DE GH EG DH BE CH'],
  fork: [[1, 2, 1, 2, 2, 1], 'AB AC BD CD DE DF EG FH GI HI', 'BC EF GH BF CE DG DH'],
  mirror: [[1, 3, 1, 3, 1], 'AB AC AD BE CE DE EF EG EH FI GI HI', 'BC CD FG GH BF DH CG'],
  narrows: [[1, 2, 2, 2, 2, 1], 'AB AC BD CE DF EG FH GI HJ IJ', 'BC DE FG HI EF DG FI GH'],
  breakers: [[1, 2, 3, 3, 1], 'AB AC BD BE CE CF DG EH FI GJ HJ IJ', 'BC DE EF GH HI DH EI BG CI'],
}

// У каждой главы свой набор проливов, задач и ограничений. В начале правила
// вводятся по одному; в последней трети приходится сочетать всё сразу.
const voyages = [
  [
    'Зубы рифа',
    'Рифы отнимают два корабля в пути. Иногда выгоднее обойти их.',
    'pearl gulf fork hook',
    'ports',
    'reef',
    24,
    10,
  ],
  [
    'Паруса течения',
    'Морское течение ускоряет флот лишь в сторону стрелки.',
    'gulf fan gates narrows',
    'ports',
    'current',
    24,
    10,
  ],
  [
    'Зеркало прилива',
    'Через мели можно пройти на нечётных ходах. Готовьте обход.',
    'chain bridge pearl mirror',
    'ports',
    'shoal',
    24,
    10,
  ],
  [
    'Каменные гавани',
    'Гарнизон за стеной выдерживает два дополнительных попадания.',
    'gates mirror hook breakers',
    'ports',
    'wall',
    24,
    10,
  ],
  [
    'Огни дозора',
    'Удержите любые два сигнальных маяка из трёх.',
    'hook crown bridge fan',
    'beacons',
    'current',
    22,
    9,
  ],
  [
    'Штурм цитадели',
    'Одного большинства мало: возьмите чужую крепость.',
    'fan narrows gates fork',
    'fort',
    'wall reef',
    23,
    10,
  ],
  [
    'Нить маяков',
    'Соедините крепость с особым портом цепью своих портов.',
    'fork chain bridge narrows',
    'supply',
    'shoal current',
    21,
    8,
  ],
  [
    'Пенные каньоны',
    'Мели перекрывают прямой путь. Используйте течение на обходе.',
    'crown mirror hook breakers',
    'beacons ports',
    'shoal current',
    22,
    9,
  ],
  [
    'Сады за стеной',
    'Отбивайте гавани по одной или штурмуйте крепость в обход.',
    'breakers fan bridge gates',
    'fort ports',
    'wall current',
    22,
    10,
  ],
  [
    'Кольцо бурь',
    'На рифах важен размер флота; у маяков важен и момент.',
    'narrows breakers crown chain',
    'beacons',
    'reef shoal',
    21,
    9,
  ],
  [
    'Янтарный караван',
    'Сохраняйте связный путь. Потеря среднего порта разорвёт его.',
    'bridge fork narrows hook',
    'supply',
    'reef wall',
    20,
    8,
  ],
  [
    'Белая арка',
    'За укреплениями начинается короткий выход к вражьему форту.',
    'gates crown mirror fan',
    'fort beacons',
    'wall current shoal',
    22,
    10,
  ],
  [
    'Тёмная отмель',
    'Выбирайте между быстрым броском и безопасным маршрутом.',
    'chain narrows breakers bridge',
    'supply fort',
    'reef current shoal',
    21,
    9,
  ],
  [
    'Озёрный ветер',
    'Два сигнала дают победу, даже если у соперника больше портов.',
    'mirror fan hook crown',
    'beacons ports supply',
    'wall current',
    21,
    9,
  ],
  [
    'Якоря и молнии',
    'Красный уже владеет дальним портом. Смотрите на его ответ.',
    'fork breakers narrows hook',
    'fort supply',
    'reef shoal wall',
    22,
    10,
  ],
  [
    'Три флага',
    'Задача меняется от бухты к бухте: читайте её перед ходом.',
    'crown bridge gates narrows',
    'beacons fort supply',
    'reef wall current shoal',
    21,
    9,
  ],
  [
    'За краем карты',
    'Последний поход сводит воедино сигналы, штурм и снабжение.',
    'breakers crown narrows hook',
    'supply beacons fort ports',
    'reef current shoal wall',
    21,
    9,
  ],
].map(([title, tip, charts, goals, hazards, max, star]) => ({
  title,
  tip,
  charts: charts.split(' '),
  goals: goals.split(' '),
  hazards: hazards.split(' '),
  max,
  star,
}))

export const expeditionChapters = voyages.map(({ title }) => title)
export const expeditionTips = voyages.map(({ tip }) => tip)
export const laneKey = (a, b) => (a < b ? a + ':' + b : b + ':' + a)

function shuffled(items, rng) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
function hops(ports, owner) {
  const queue = ports.filter((p) => p.owner === owner)
  const steps = ports.map((p) => (p.owner === owner ? 0 : Infinity))
  for (const p of queue) {
    for (const id of p.adj) {
      if (steps[id] !== Infinity) continue
      steps[id] = steps[p.id] + 1
      queue.push(ports[id])
    }
  }
  return steps
}

export function expedition(level) {
  const index = level - LEGACY_LEVELS - 1
  const region = Math.floor(index / EXPEDITION_SIZE)
  const leg = index % EXPEDITION_SIZE
  const policy = voyages[region]
  const rng = random(level + 19187)
  const chart = policy.charts[(leg + Math.floor(leg / 5)) % policy.charts.length]
  const [counts, fixed, optional] = charts[chart]
  const mix = Math.floor(leg / 5)
  const reflected = rng() < 0.5
  const ports = counts.flatMap((count, col) =>
    Array.from({ length: count }, (_, row) => {
      const isFort = col === 0 || col === counts.length - 1
      const y =
        count === 3
          ? 0.05 + row * 0.45
          : count === 2
            ? 0.16 + row * 0.68
            : counts[col - 1] === 1 && !isFort
              ? 0.58
              : counts[col + 1] === 1 && !isFort
                ? 0.42
                : 0.5
      const variable = isFort ? 0 : (rng() - 0.5) * 0.04
      return {
        x: col / (counts.length - 1) + variable,
        y: reflected ? 1 - y : y,
        kind: isFort ? 3 : (col + row + Math.floor(rng() * 3)) % 3,
        owner: col === 0 ? 1 : isFort ? 2 : 0,
        fleet:
          col === 0
            ? 16 + (leg % 3) - Math.floor(region / 10)
            : isFort
              ? 9 + Math.floor(region / 4) + (leg % 3)
              : 2 + Math.floor(rng() * (3 + mix)) + Math.floor(region / 8),
        built: false,
        adj: [],
      }
    })
  )
  ports.forEach((p, id) => (p.id = id))
  const links = [...fixed.split(' '), ...shuffled(optional.split(' '), rng).slice(0, 1 + (leg % 4))].map(
    (route) => [...route].map((letter) => letter.charCodeAt(0) - 65)
  )
  for (const [a, b] of links) {
    ports[a].adj.push(b)
    ports[b].adj.push(a)
  }
  const core = ports.filter((p) => p.x > 0.29 && p.x < 0.71)
  const last = ports.length - 1
  const mode = policy.goals[(leg + mix) % policy.goals.length]
  if (mode === 'fort') ports[0].fleet += 4
  if (region >= 7) ports[0].fleet += 2
  if (region >= 6 && (leg % 5 >= 2 || region >= 10)) {
    const escort = ports[ports[0].adj[(leg + region) % ports[0].adj.length]]
    escort.owner = 1
    escort.fleet = 5 + (leg % 3)
  }
  if (region >= 7 && (leg % 5 >= 3 || region >= 14)) {
    const pockets = ports[last].adj.filter((id) => !core.some((p) => p.id === id))
    if (pockets.length) {
      const watch = ports[pockets[(leg + region) % pockets.length]]
      watch.owner = 2
      watch.fleet = 5 + (leg % 3)
    }
  }
  const blue = hops(ports, 1)
  const red = hops(ports, 2)
  // Гонка за сигналом не должна заканчиваться, пока игрок ещё в дальнем проливе.
  const balanced = core.filter(
    (p) => red[p.id] > 1 && blue[p.id] <= red[p.id] && (mode !== 'supply' || region >= 11 || blue[p.id] >= 2)
  )
  const targets = (mode === 'supply' || mode === 'beacons') && balanced.length ? balanced : core
  let charter = targets[(leg + region) % targets.length].id
  const homeSide = ports
    .filter((p) => p.owner === 0 && p.id !== charter && p.x > 0.15 && blue[p.id] < red[p.id])
    .sort((a, b) => blue[a.id] - blue[b.id])
  const rivalSide = ports
    .filter((p) => p.owner === 0 && p.id !== charter && p.x < 0.99 && blue[p.id] >= red[p.id])
    .sort((a, b) => red[a.id] - red[b.id])
  const signalA = homeSide[leg % Math.min(homeSide.length, 2)]
  const signalB =
    rivalSide[leg % Math.min(rivalSide.length, 2)] || core.find((p) => p.id !== charter && p !== signalA)
  const marks = mode === 'beacons' ? [charter, signalA.id, signalB.id] : []
  if (mode === 'beacons' && region >= 11) {
    const remaining = core.filter((p) => !marks.includes(p.id))
    const relay =
      remaining[(leg + region) % remaining.length] ||
      ports.find((p) => p.owner === 0 && !marks.includes(p.id))
    marks.push(relay.id)
  }
  if (mode === 'supply' && (region >= 11 || blue[charter] < 2)) {
    const remaining = ports
      .filter((p) => p.owner === 0 && p.id !== charter && blue[p.id] >= 2 && red[p.id] >= 2)
      .sort((a, b) => blue[a.id] - red[a.id] - (blue[b.id] - red[b.id]))
    const relay = remaining[leg % Math.min(remaining.length, 2)] || core.find((p) => p.id !== charter)
    if (relay) marks.push(relay.id)
  }
  const lanes = {}
  const candidates = shuffled(
    links.filter(([a, b]) => leg >= 5 || (a !== 0 && b !== 0)),
    rng
  )
  const count = 2 + mix + Number(region >= 7)
  let placed = 0
  for (const [a, b] of candidates) {
    if (placed >= count) break
    const kind = policy.hazards[placed % policy.hazards.length]
    if (kind === 'wall') {
      const id = a === 0 || (b !== last && (placed + leg) % 2 === 0) ? b : a
      if (ports[id].wall || id === 0) continue
      ports[id].wall = 2
    } else {
      const downwind = (placed + leg) % 3 !== 0 ? a : b
      lanes[laneKey(a, b)] = { kind, from: downwind }
    }
    placed++
  }
  // Ручные развилки снабжения: оставляют время провести обоз, но не
  // снимают угрозу соперника и не заменяют захват порта бонусом.
  switch (level) {
    case 285:
      ports[1].fleet += 4 // Эскорт должен успеть перевезти флот через два порта.
      break
    case 289:
      lanes['4:6'] = { kind: 'shoal', from: 6 }
      lanes['3:4'] = { kind: 'current', from: 3 }
      break
    case 290:
      ports[2].fleet += 1
      break
    case 362:
    case 371:
      charter = 4 // Путь открыт с двух подходов, а не только со стороны красных.
      break
    case 372:
      ports[2].fleet += 5
      lanes['4:5'] = { kind: 'current', from: 4 }
      break
    case 418:
      lanes['3:4'] = { kind: 'current', from: 3 }
      lanes['4:6'] = { kind: 'shoal', from: 6 }
      break
    case 428:
    case 438:
      marks.push(2) // У каравана должен быть путь к обеим сторонам бухты.
      break
  }
  // В партии на штурм последние форты всегда укреплены, даже если скал
  // на остальной карте мало: важен момент, когда гильдия собирает флот.
  if (mode === 'fort') ports[last].wall = ports[0].wall = 2
  // В длинных штурмах сильный коридор позволяет взять звезду за скорость,
  // но только если провести флот по нему до того, как соперник закроет подходы.
  switch (level) {
    case 271:
      ports[0].fleet += 5
      break
    case 272:
    case 477:
      ports[0].fleet += 1
      break
    case 279:
    case 412:
    case 443:
    case 450:
      for (const [a, b] of links.filter(([a, b]) => a % 2 === 0 && b - a === 2)) {
        lanes[laneKey(a, b)] = { kind: 'current', from: a }
      }
      break
  }

  return {
    level,
    ports,
    links,
    lanes,
    turn: 1,
    max: policy.max - Number(leg % 5 === 4),
    starTurns: policy.star + Number(level === 272 || level === 477),
    goal: Math.floor(ports.length / 2) + 1,
    mode,
    marks,
    signals: mode === 'beacons' ? marks.length - 1 : 0,
    rule: region < 4 ? 0 : (leg + region) % 5,
    charter,
    cargo: mode === 'supply' ? 2 : (leg + region) % 3,
    chart,
    columns: counts.length,
    rank: (level - 1) / (LEGACY_LEVELS + voyages.length * EXPEDITION_SIZE - 1),
  }
}
