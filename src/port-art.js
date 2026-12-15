// Векторные детали лежат поверх атласа суши и двигаются независимо от меток.
export const shield =
  '<svg class="shield" viewBox="0 0 18 20" fill="currentColor" aria-hidden="true"><path d="M9 0 17 3v6q0 6-8 11Q1 15 1 9V3z"/><path d="M9 3v13q5-4 5-7V5z" fill="#176375"/></svg>'
const harbor = `
  <path class="quay" d="M66 74l9 1 4 5m-6-4 4 8m-7-8 3 8"/>
  <g class="tender"><path fill="#81472f" d="M71 80h14l-2 4H74z"/><path fill="#fff0b0" d="M77 72v8h-5z"/><path fill="#fffce1" d="M78 71v9h5z"/></g>`
const details = [
  `<path class="beacon-ray" d="M50 21l42 -9v12z"/><circle class="beacon-fire" cx="50" cy="21" r="2"/>`,
  harbor,
  `<g class="grain"><path d="M29 67q-1-8-4-10m4 10q0-9 4-11m-2 11q2-7 6-7m-9 7q-2-5-5-5" fill="none" stroke="#ffe0a2" stroke-width="1.3" stroke-linecap="round"/></g>`,
  `<path class="pennant" d="M52 9V0q5-2 13 0l-2 3 2 3q-8-2-13 0z"/>`,
]
export function portArt(p) {
  return `<svg class="port-art" viewBox="0 0 100 100" aria-hidden="true">${details[p.kind]}${
    p.wall
      ? '<path class="seawall" d="M30 74l3-7 4 2-1 3 4 1 1-3 5 1-1 4 5 1 1-4 5 1-1 4 5-1 1-4 5-1-1 4 4-2 1-4 4-2-3 8q-21 12-41-1z"/>'
      : ''
  }</svg><span class="wake-ring" aria-hidden="true"></span>`
}

const routeIcons = {
  reef: '<path d="m-5 4 3-7 3 3 2-1 3 5z"/>',
  current: '<path d="M-5 0h9m-3-3 4 3-4 3"/>',
  shoal: '<path d="M-5 -2q2-3 5 0t5 0m-10 5q2-3 5 0t5 0"/>',
}
export const laneArt = (name, kind) =>
  `<g id="mark-${name}" class="lane-mark ${kind}"><circle r="8"/>${routeIcons[kind]}</g>`

export function portPulse(element, kind) {
  const flag = element.querySelector('.flag')
  const ring = element.querySelector('.wake-ring')
  const colors = {
    capture: '#ffe5a0',
    aid: '#a9efff',
    blocked: '#ffac8c',
    build: '#f3bf80',
    tide: '#b3eff2',
  }
  const frames = {
    capture: [
      { translate: '0 -9px', scale: 0.8, opacity: 0.28 },
      { translate: '0 1px', scale: 1.1, opacity: 1, offset: 0.7 },
      { translate: '0 0', scale: 1, opacity: 1 },
    ],
    aid: [
      { translate: '0 5px', opacity: 0.5 },
      { translate: '0 0', opacity: 1 },
    ],
    blocked: [{ translate: '-4px 0' }, { translate: '3px 0' }, { translate: '0 0' }],
    build: [{ scale: 0.82 }, { scale: 1.1 }, { scale: 1 }],
    tide: [{ filter: 'brightness(1.48)' }, { filter: 'brightness(1)' }],
  }
  ring.style.borderColor = colors[kind]
  return [
    ring.animate(
      [
        { scale: 0.7, opacity: 0.85 },
        { scale: 1.42, opacity: 0 },
      ],
      { duration: kind === 'tide' ? 350 : 540, easing: 'ease-out' }
    ),
    flag.animate(frames[kind], { duration: 360, easing: 'ease-out' }),
  ]
}
