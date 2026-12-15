import { previewRoute } from './game.js'

// Кэш существует только внутри текущего состояния доски. Карта и новый
// счётчик хода проверяются при чтении, а изменения флота сбрасываются явно.
export function forecastCache(compute = previewRoute) {
  let board, turn
  const values = new Map()
  return {
    read(state, from, to, half = false) {
      if (state !== board || state.turn !== turn) {
        board = state
        turn = state.turn
        values.clear()
      }
      if (!state.ports[from]?.adj.includes(to)) return null
      const key = from + ':' + to + ':' + Number(half)
      if (!values.has(key)) values.set(key, compute(state, from, to, half))
      return values.get(key)
    },
    clear() {
      values.clear()
    },
  }
}
