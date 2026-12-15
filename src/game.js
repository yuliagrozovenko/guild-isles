import { LEVELS, random } from './campaign.js'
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
  const rng = random(level + 8291),
    rank = (level - 1) / (LEVELS - 1)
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
  const s = {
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
  if (valid(s, save)) {
    s.turn = save.turn
    for (const p of ports) [p.owner, p.fleet, p.built] = save.ports[p.id]
  }
  return s
}
export function snapshot(s) {
  return { level: s.level, turn: s.turn, ports: s.ports.map((p) => [p.owner, p.fleet, p.built]) }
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
  return [1, 2].every((o) => {
    const n = save.ports.filter(([owner]) => owner === o).length
    return n > 0 && n < s.goal
  })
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
export function arrival(owner, target, power) {
  if (target.owner === owner) return { owner, fleet: Math.min(99, target.fleet + power) }
  if (power > target.fleet) return { owner, fleet: Math.min(99, power - target.fleet) }
  return { owner: target.owner, fleet: target.fleet - power }
}
// Число на метке относится к прибытию. Ответ проверяем до прилива на копии:
// одной лишь близости сильного флота недостаточно, он может пойти в другой порт.
export function previewRoute(s, from, to, half = false) {
  if (!s.ports[from]?.adj.includes(to)) return null
  const trial = { ...s, ports: s.ports.map((p) => ({ ...p })) }
  if (!move(trial, 1, { from, to, half })) return null
  const target = trial.ports[to]
  if (target.owner !== 1) return { kind: 'short', count: target.fleet + 1 }
  const preview = { kind: s.ports[to].owner === 1 ? 'aid' : 'capture', count: target.fleet }
  const reply = winner(trial) ? null : choose(trial)
  if (reply?.to === to && move(trial, 2, reply) && target.owner === 2)
    preview.counter = { from: reply.from, count: target.fleet }
  return preview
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
  const send = crew(p, a.half)
  if (!q || !send || !p.adj.includes(q.id)) return false
  p.fleet -= send
  Object.assign(q, arrival(owner, q, send + passage(s, p)))
  return true
}
export function choose(s, o = 2) {
  if (o === 2 && ((s.level <= 3 && s.turn % 2 === 1) || (s.level <= 32 && s.turn % 4 === 1))) return null
  const choices = []
  for (const p of s.ports) {
    if (p.owner !== o || p.fleet < 2) continue
    const nearby = p.adj.map((id) => s.ports[id])
    for (const t of nearby) {
      const f = crew(p) + passage(s, p)
      const canTake = f > t.fleet
      const ahead = o === 1 ? t.x > p.x : t.x < p.x
      if (t.owner === o) {
        if (ahead && t.adj.some((i) => s.ports[i].owner !== o))
          choices.push({ from: p.id, to: t.id, score: 1 + f * 0.08 })
      } else if (canTake) {
        const value = t.owner ? 9 : 5
        choices.push({
          from: p.id,
          to: t.id,
          score: value + production(s, t) - t.fleet * 0.32 + (ahead ? 0.25 : 0),
        })
      }
    }
  }
  return choices.sort((a, b) => b.score - a.score)[0] || null
}
export function totals(s, o) {
  const mine = s.ports.filter((p) => p.owner === o)
  return { count: mine.length, fleet: mine.reduce((n, p) => p.fleet + n, 0) }
}
export function winner(s) {
  const a = totals(s, 1),
    b = totals(s, 2)
  if (a.count >= s.goal || !b.count) return 1
  if (b.count >= s.goal || !a.count) return 2
  if (s.turn <= s.max) return 0
  return a.count > b.count || (a.count === b.count && a.fleet > b.fleet) ? 1 : 2
}
export function tide(s) {
  for (const p of s.ports) if (p.owner) p.fleet = Math.min(99, p.fleet + production(s, p))
  s.turn++
}
