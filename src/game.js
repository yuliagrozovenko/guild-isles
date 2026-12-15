import { LEGACY_LEVELS, LEVELS, random } from './campaign.js'
import { expedition, expeditionChapters, laneKey } from './expedition.js'
export const chapters = [
  'Жемчужный залив',
  'Киты на рассвете',
  'Три маяка',
  'Солёный берег',
  'Синие проливы',
  'Песнь прилива',
  'Шёлковый путь',
  'Южный ветер',
  'Облачные скалы',
  'Корона моря',
  ...expeditionChapters,
]
export const names = ['Маяк', 'Гавань', 'Мельница', 'Крепость']
export const rules = ['Спокойное море', 'Попутный ветер', 'Богатый урожай', 'Туман', 'Прилив']
export const effects = [
  '',
  'Каждый третий ход флот получает +2 в пути',
  'Мельницы дают по 3 корабля',
  'На чётных ходах маяки не строят корабли',
  'Каждый четвёртый ход порты строят вдвое больше',
]
export function archipelago(level, save = null) {
  const s = level <= LEGACY_LEVELS ? classic(level) : expedition(level)
  if (valid(s, save)) {
    s.turn = save.turn
    for (const p of s.ports) [p.owner, p.fleet, p.built] = save.ports[p.id]
  }
  return s
}
// Свой расклад, без номера этапа, наград и генератора кампании.
// Каждый старт получает собственные порты и пути, в том числе после поражения.
export function beaconTrial() {
  const ports = [
    ['Крепость', 3, 1, 9],
    ['Гавань', 1, 1, 8],
    ['Мельница', 2, 0, 4],
    ['Застава', 1, 2, 5],
    ['Маяк у мельницы', 0, 0, 6],
    ['Маяк у заставы', 0, 0, 5],
    ['Форт соперника', 3, 2, 11],
  ].map(([label, kind, owner, fleet], id) => ({
    id,
    label,
    kind,
    owner,
    fleet,
    home: owner === 1,
    built: false,
    adj: [],
    x: Math.floor(id / 2) / 3,
    y: id === 6 ? 0.5 : id % 2 ? 0.86 : 0.14,
  }))
  const links = [
    [0, 2],
    [1, 3],
    [2, 3],
    [2, 4],
    [3, 5],
    [4, 5],
    [4, 6],
    [5, 6],
  ]
  for (const [a, b] of links) {
    ports[a].adj.push(b)
    ports[b].adj.push(a)
  }
  return { trial: true, ports, links, turn: 1, max: 6, rule: 0, mode: 'beacons', marks: [4, 5], signals: 2 }
}
export function trialStatus(s) {
  const lost = s.ports.find((p) => p.home && p.owner !== 1)
  const lit = s.marks.filter((id) => s.ports[id].owner === 1).length
  // Соперник может занять оба маяка — их ещё можно вернуть. Родные порты неприкосновенны.
  return { lost, lit, result: lost || s.turn > s.max ? 2 : lit === s.signals ? 1 : 0 }
}
function classic(level) {
  const rng = random(level + 8291),
    rank = (level - 1) / (LEGACY_LEVELS - 1)
  const lanes = level < 5 ? 2 : ((level + 1) % 3) + 1
  const sides = level > 32 && level % 3 !== 0 ? 3 : 2
  const columns = [1, sides, level === 1 ? 1 : lanes, sides, 1]
  const ports = [],
    links = []
  let last = []
  for (const [col, count] of columns.entries()) {
    const current = []
    for (let i = 0; i < count; i++) {
      const home = col === 0 || col === 4
      const x = col / 4 + (home ? 0 : (rng() - 0.5) * 0.045)
      const y = count === 1 ? 0.5 : count === 2 ? 0.16 + i * 0.68 : i * 0.5
      const kind = home ? 3 : level === 1 ? [0, 2, 1, 0, 2][ports.length - 1] : Math.floor(rng() * 3)
      const owner = col === 0 ? 1 : col === 4 ? 2 : 0
      const fleet =
        owner === 1
          ? 14 - Math.floor(rank * 2)
          : owner === 2
            ? 6 + Math.floor(rank * 4)
            : 1 + Math.floor(rng() * (3 + rank * (col === 1 ? 1.5 : 3)))
      const id = ports.length
      current.push(id)
      ports.push({
        id,
        x,
        y: y + (count === 3 ? 0 : (rng() - 0.5) * 0.09),
        kind,
        owner,
        fleet,
        built: false,
        adj: [],
      })
      if (i > 0 && (level === 1 || rng() < 0.66)) links.push([id - 1, id])
    }
    for (const a of last) {
      for (const b of current) {
        if (last.length === 1 || count === 1 || Math.abs(ports[a].y - ports[b].y) < 0.42) links.push([a, b])
      }
    }
    if (count === last.length) links.push(rng() < 0.5 ? [last[0], current[1]] : [last[1], current[0]])
    last = current
  }
  for (const [a, b] of links) {
    ports[a].adj.push(b)
    ports[b].adj.push(a)
  }
  return {
    level,
    ports,
    links,
    turn: 1,
    max: 22,
    goal: Math.floor(ports.length / 2) + 1,
    rule: level < 4 ? 0 : level % 5,
    // Each charter selects a real neutral settlement. The first stretch is a tutorial.
    charter:
      (level < 8 ? 1 : level % 3 === 0 ? 1 + sides : 1) +
      ((level - 1) % (level === 1 ? 1 : level >= 8 && level % 3 === 0 ? lanes : sides)),
    cargo: level < 8 ? 0 : level % 3,
    rank,
  }
}
export function snapshot(s) {
  return { level: s.level, turn: s.turn, ports: s.ports.map((p) => [p.owner, p.fleet, p.built]) }
}
export function validCheckpoint(level, save) {
  return (
    Number.isInteger(level) &&
    level >= 1 &&
    level <= LEVELS &&
    valid(level <= LEGACY_LEVELS ? classic(level) : expedition(level), save)
  )
}
function valid(s, save) {
  if (
    save?.level !== s.level ||
    !Number.isInteger(save.turn) ||
    save.turn < 1 ||
    save.turn > s.max ||
    !Array.isArray(save.ports) ||
    save.ports.length !== s.ports.length
  )
    return false
  if (
    !save.ports.every(
      (p) =>
        Array.isArray(p) &&
        [0, 1, 2].includes(p[0]) &&
        Number.isInteger(p[1]) &&
        p[1] >= 0 &&
        p[1] <= 99 &&
        typeof p[2] === 'boolean'
    )
  )
    return false
  const ports = s.ports.map((p, i) => {
    const [owner, fleet, built] = save.ports[i]
    return { ...p, owner, fleet, built }
  })
  return !winner({ ...s, turn: save.turn, ports })
}
export const cargoNames = ['Корабельный лес', 'Мастерская', 'Почтовый маяк']
export const cargoRules = [
  'Порт строит ещё один корабль',
  'Верфь стоит два корабля',
  '+2 корабля в пути из порта',
]
export const buildCost = (s, p) => (s.cargo === 1 && s.charter === p.id ? 2 : 4)
export const passage = (s, p) => wind(s) + (s.cargo === 2 && s.charter === p.id ? 2 : 0)
export function production(s, p) {
  if (p.kind === 0 && s.rule === 3 && s.turn % 2 === 0) return 0
  const base = p.kind === 2 && s.rule === 2 ? 3 : p.kind >= 2 ? 2 : 1
  return (
    (base + Number(p.built) + Number(s.cargo === 0 && p.id === s.charter)) *
    (s.rule === 4 && s.turn % 4 === 0 ? 2 : 1)
  )
}
export const wind = (s) => (s.rule === 1 && s.turn % 3 === 0 ? 2 : 0)
export const crew = (p, half = false) => Math.max(0, half ? Math.floor(p.fleet / 2) : p.fleet - 1)
export const lane = (s, a, b) => s.lanes?.[laneKey(a, b)]
export const openLane = (s, route) => route?.kind !== 'shoal' || s.turn % 2 === 1
const laneBonus = (route, from) =>
  route?.kind === 'current' && route.from === from ? 2 : route?.kind === 'reef' ? -2 : 0
export function course(s, from, to, half = false) {
  const p = s.ports[from]
  if (!p?.adj.includes(to)) return null
  const send = crew(p, half)
  if (!send) return null
  const route = lane(s, from, to)
  return {
    send,
    power: Math.max(1, send + passage(s, p) + laneBonus(route, from)),
    closed: !openLane(s, route),
  }
}
export const defense = (p) => p.fleet + (p.fleet > 0 ? p.wall || 0 : 0)
export function arrival(owner, target, power) {
  if (target.owner === owner) return { owner, fleet: Math.min(99, target.fleet + power) }
  const guard = defense(target)
  if (power > guard) return { owner, fleet: Math.min(99, power - guard) }
  return { owner: target.owner, fleet: Math.min(target.fleet, guard - power) }
}
// Число на метке относится к прибытию. Ответ проверяем до прилива на копии:
// одной лишь близости сильного флота недостаточно, он может пойти в другой порт.
export function previewRoute(s, from, to, half = false) {
  if (s.ports[from]?.owner !== 1) return null
  const trip = course(s, from, to, half)
  if (!trip) return null
  if (trip.closed) return { kind: 'closed' }
  const trial = { ...s, ports: s.ports.map((p) => ({ ...p })) }
  if (!move(trial, 1, { from, to, half })) return null
  const target = trial.ports[to]
  const preview =
    target.owner !== 1
      ? { kind: 'short', count: defense(s.ports[to]) + 1 - trip.power }
      : { kind: s.ports[to].owner === 1 ? 'aid' : 'capture', count: target.fleet }
  // В испытании даже неудачная атака может оставить без защиты другой родной порт.
  if (!s.trial && preview.kind === 'short') return preview
  const reply = winner(trial) ? null : choose(trial)
  if (reply && (reply.to === to || (s.trial && trial.ports[reply.to].home)) && move(trial, 2, reply)) {
    if (reply.to === to && target.owner === 2 && preview.kind !== 'short')
      preview.counter = { from: reply.from, count: target.fleet }
    if (s.trial) {
      const { lost } = trialStatus(trial)
      if (lost) preview.loss = lost.label
    }
  }
  return preview
}
// Разворачиваем известные игроку числа. Расчёт перехода и предупреждение
// общие с ходом и меткой на карте; доска не меняется.
export function routeReport(s, from, to, half = false, forecast) {
  const source = s.ports[from]
  const target = s.ports[to]
  if (source?.owner !== 1 || !target) return null
  const trip = course(s, from, to, half)
  if (!trip) return null
  if (trip.closed) return { closed: true }
  const route = lane(s, from, to)
  const breeze = wind(s)
  const harbor = passage(s, source) - breeze
  const terrain = { kind: route?.kind, bonus: laneBonus(route, from) }
  const after = arrival(1, target, trip.power)
  const prediction = forecast ?? previewRoute(s, from, to, half)
  return {
    closed: false,
    sent: trip.send,
    home: source.fleet - trip.send,
    power: trip.power,
    breeze,
    harbor,
    terrain,
    minimum: trip.power > trip.send + breeze + harbor + terrain.bonus,
    before: {
      owner: target.owner,
      fleet: target.fleet,
      wall: target.owner !== 1 ? defense(target) - target.fleet : 0,
    },
    after,
    missing: after.owner === 1 ? 0 : defense(target) + 1 - trip.power,
    counter: prediction?.counter?.count ?? null,
    ...(prediction?.loss ? { loss: prediction.loss } : {}),
  }
}
export function move(s, owner, a) {
  if (!a) return true
  const p = s.ports[a.from],
    q = s.ports[a.to]
  if (!p || p.owner !== owner) return false
  if (a.build) {
    if (p.built || p.fleet <= buildCost(s, p)) return false
    p.fleet -= buildCost(s, p)
    p.built = true
    return true
  }
  const trip = q && course(s, a.from, a.to, a.half)
  if (!trip || trip.closed) return false
  p.fleet -= trip.send
  Object.assign(q, arrival(owner, q, trip.power))
  return true
}
export function choose(s, o = 2) {
  if (!s.trial && o === 2 && ((s.level <= 3 && s.turn % 2 === 1) || (s.level <= 32 && s.turn % 4 === 1)))
    return null
  // При равенстве остаётся первый кандидат, как при стабильной сортировке.
  // Прогноз многократно вызывает choose для одной карты. Достаточно хранить максимум.
  let best = null
  for (const p of s.ports) {
    if (p.owner !== o || p.fleet < 2) continue
    for (const id of p.adj) {
      const t = s.ports[id]
      const trip = course(s, p.id, t.id)
      if (trip.closed) continue
      const f = trip.power
      let score
      const ahead = o === 1 ? t.x > p.x : t.x < p.x
      if (t.owner === o) {
        if (!ahead || !t.adj.some((i) => s.ports[i].owner !== o)) continue
        score = 1 + f * 0.08
      } else {
        if (f <= defense(t)) continue
        const value = t.owner ? 9 : 5
        const decisive = s.mode ? objectiveValue(s, o, t) : 0
        score = value + production(s, t) - defense(t) * 0.32 + (ahead ? 0.25 : 0) + decisive
      }
      if (!best || score > best.score) best = { from: p.id, to: t.id, score }
    }
  }
  return best
}
export function totals(s, o) {
  let count = 0,
    fleet = 0
  for (const p of s.ports)
    if (p.owner === o) {
      count++
      fleet += p.fleet
    }
  return { count, fleet }
}
const ownFort = (s, owner) => (owner === 1 ? 0 : s.ports.length - 1)
export function supply(s, owner, extra) {
  const first = ownFort(s, owner)
  const visited = new Set(s.ports[first].owner === owner || first === extra ? [first] : [])
  // Достаточно контролировать порты на пути. Цепь снабжения не прерывается в отлив.
  for (const id of visited)
    for (const other of s.ports[id].adj)
      if (s.ports[other].owner === owner || other === extra) visited.add(other)
  return visited
}
export function objective(s, owner) {
  if (s.mode === 'beacons') return s.marks.filter((id) => s.ports[id].owner === owner).length >= s.signals
  if (s.mode === 'fort') return s.ports[ownFort(s, 3 - owner)].owner === owner
  if (s.mode === 'supply') {
    const chain = supply(s, owner)
    return chain.has(s.charter) && s.marks.every((id) => chain.has(id))
  }
  return totals(s, owner).count >= s.goal
}
function objectiveValue(s, owner, t) {
  if (s.mode === 'ports') return totals(s, owner).count === s.goal - 1 ? 30 : 0
  if (s.mode === 'beacons') {
    if (!s.marks.includes(t.id)) return 0
    return s.marks.filter((id) => s.ports[id].owner === owner).length >= s.signals - 1 ? 30 : 3
  }
  if (s.mode === 'fort') return t.id === ownFort(s, 3 - owner) ? 30 : t.wall ? 1 : 0
  const chain = supply(s, owner, t.id)
  if (chain.has(s.charter) && s.marks.every((id) => chain.has(id))) return 30
  if (s.marks.includes(t.id)) return 4
  const goal = s.ports[s.charter]
  return t.id === goal.id ? 4 : Math.max(0, 3 - 4 * Math.abs(goal.x - t.x))
}
export function winner(s) {
  if (s.trial) return trialStatus(s).result
  const a = totals(s, 1),
    b = totals(s, 2)
  if (!b.count || objective(s, 1)) return 1
  if (!a.count || objective(s, 2)) return 2
  if (s.turn <= s.max) return 0
  if (s.mode && s.mode !== 'ports') return 2
  return a.count > b.count || (a.count === b.count && a.fleet > b.fleet) ? 1 : 2
}
export function tide(s) {
  for (const p of s.ports) if (p.owner) p.fleet = Math.min(99, p.fleet + production(s, p))
  s.turn++
}
