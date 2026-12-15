import { chapter, chapterRange, LEVELS } from './campaign.js'

export const BAR = 24
export const LEAD = 0
export const BASS = 1
export const ECHO = 2
export const TRIAL_SCORE = 'two-beacons'

// «Огни фарватера». Ответ второго маяка вступает с затакта;
// после ложной каденции опускаем зов на октаву в эхо и возвращаемся к ре.
// В такте 6/8 каждая восьмая занимает четыре доли сетки.
function lighthouseScore() {
  const barSeconds = 2.8
  const events = []
  const harmony = [
    [38, 45, 53],
    [34, 41, 50],
    [41, 48, 57],
    [36, 43, 52],
    [38, 45, 53],
    [43, 50, 58],
    [33, 40, 49],
    [38, 45, 53],
  ]
  const melody = [
    [
      [0, 6, 62],
      [8, 3, 69],
      [12, 9, 65],
    ],
    [
      [4, 7, 70],
      [12, 5, 69],
      [18, 5, 65],
    ],
    [
      [0, 3, 64],
      [4, 6, 65],
      [12, 11, 69],
    ],
    [
      [0, 7, 67],
      [8, 3, 64],
      [12, 5, 60],
      [20, 3, 64],
    ],
    [
      [0, 6, 65],
      [8, 3, 69],
      [12, 9, 74],
    ],
    [
      [4, 5, 70],
      [10, 5, 67],
      [16, 7, 62],
    ],
    [
      [0, 3, 64],
      [4, 7, 69],
      [12, 3, 64],
      [16, 5, 61],
    ],
    [
      [0, 7, 62],
      [8, 3, 57],
      [12, 9, 62],
    ],
  ]
  for (const [bar, [bass, fifth, third]] of harmony.entries()) {
    const start = bar * BAR
    events.push([BASS, start, 11, bass, 0.87], [BASS, start + 12, 9, fifth, 0.53])
    events.push([ECHO, start + 4, 14, third, 0.55])
    if (bar % 2 === 0) events.push([ECHO, start + 14, 9, melody[bar][0][2] - 12, 0.45])
    for (const [at, span, midi] of melody[bar]) {
      events.push([LEAD, start + at, span, midi, at === 0 ? 0.96 : span <= 3 ? 0.64 : 0.82])
    }
  }
  return {
    title: 'Огни фарватера',
    metre: '6/8',
    barSeconds,
    seconds: 8 * barSeconds,
    color: 1,
    surf: 2041,
    harmony,
    events,
  }
}

const scales = [
  [0, 2, 4, 5, 7, 9, 11], // Ионийский
  [0, 2, 3, 5, 7, 9, 10], // Дорийский
  [0, 2, 4, 5, 7, 9, 10], // Миксолидийский
  [0, 2, 3, 5, 7, 8, 10], // Эолийский
  [0, 2, 4, 6, 7, 9, 11], // Лидийский
  [0, 1, 3, 5, 7, 8, 10], // Фригийский
]
// Размер, длительность такта в секундах, ноты фразы в 24 долях такта.
const metres = [
  [
    '4/4',
    2.92,
    [
      [1, 6, 12, 17],
      [0, 5, 8, 16],
      [3, 9, 13, 20],
      [0, 7, 15, 19],
      [2, 8, 14, 18],
    ],
  ],
  [
    '3/4',
    2.73,
    [
      [0, 7, 12, 16],
      [0, 4, 10, 17],
      [2, 8, 15, 19],
      [0, 8, 13, 16],
      [3, 9, 13, 20],
    ],
  ],
  [
    '6/8',
    2.8,
    [
      [0, 4, 12, 16],
      [0, 8, 12, 20],
      [4, 8, 12, 16],
      [0, 4, 8, 12],
      [0, 6, 12, 19],
    ],
  ],
]

// По одному авторскому зову на главу в порядке карты экспедиций.
// Название, лад, тоника, размер, оборот гармонии, ступени зова.
const themes = [
  ['Утро над бухтой', 1, 50, 0, 0, [0, 4, 2, 1]],
  ['Большая вода', 0, 48, 1, 1, [4, 2, 0, 1]],
  ['Три огня', 4, 53, 2, 2, [0, 2, 3, 4]],
  ['Письмо с берега', 2, 48, 0, 3, [0, 4, 5, 2]],
  ['Синева пролива', 1, 55, 1, 2, [2, 1, 4, 0]],
  ['Две волны', 3, 50, 2, 0, [4, 2, 1, 2]],
  ['Вымпел на ветру', 2, 53, 2, 3, [4, 5, 2, 0]],
  ['Попутный ветер', 0, 50, 0, 2, [2, 4, 2, 0]],
  ['За облаками', 4, 48, 1, 0, [1, 3, 4, 2]],
  ['Корона на воде', 1, 50, 0, 1, [0, 2, 4, 7]],
  ['Между рифами', 5, 52, 1, 3, [0, 2, 1, 4]],
  ['Стрелка течения', 2, 55, 2, 0, [2, 0, 4, 5]],
  ['Зеркало луны', 3, 48, 1, 2, [4, 3, 2, 0]],
  ['Каменные ворота', 1, 48, 0, 3, [0, 4, 1, 2]],
  ['Перекличка огней', 4, 53, 2, 1, [4, 2, 3, 1]],
  ['Перед рассветом', 3, 52, 0, 0, [0, 1, 2, 4]],
  ['Далёкий фонарь', 0, 55, 1, 3, [2, 4, 5, 4]],
  ['Там, где пена', 1, 50, 2, 0, [2, 4, 5, 2]],
  ['Тайный сад', 4, 48, 1, 2, [4, 2, 0, 3]],
  ['Море за ширмой', 5, 48, 0, 3, [0, 1, 4, 2]],
  ['Янтарь в ладони', 2, 50, 2, 2, [4, 6, 5, 2]],
  ['Белая арка', 0, 53, 1, 1, [0, 2, 5, 4]],
  ['Свет из тумана', 5, 50, 0, 0, [2, 1, 0, 4]],
  ['Ветер с озера', 4, 50, 2, 3, [2, 3, 5, 4]],
  ['Тихий гром', 3, 55, 0, 1, [4, 2, 0, 2]],
  ['Три флага', 2, 48, 2, 2, [0, 4, 2, 6]],
  ['Дальше горизонта', 1, 50, 1, 1, [0, 2, 1, 4]],
]
const courses = [
  [0, 5, 3, 4, 0, 5, 1, 0],
  [0, 3, 0, 6, 5, 3, 4, 0],
  [0, 2, 5, 4, 3, 1, 4, 0],
  [0, 6, 3, 0, 2, 5, 4, 0],
]
const calls = [
  [0, 1, 2, 3],
  [0, 2, 3, 1],
  [1, 3, 2, 0],
  [3, 0, 1, 2],
]
const answers = [
  [0, 2, 4, 2],
  [4, 5, 4, 0],
  [2, 4, 1, 0],
  [4, 2, 3, 0],
]

const degree = (scale, i) => scale[i % 7] + 12 * Math.floor(i / 7)
const fold = (midi, low) => low + ((midi - low + 24) % 12)

// Одни и те же авторские темы главы слышны в репликах, но у каждой карты
// свой зов, ответ, ритм и гармонический маршрут. Номер загруженной карты —
// единственный вход: ни ходы, ни владение портами, ни ИИ сюда не попадают.
export function coastalScore(level) {
  if (level === TRIAL_SCORE) return lighthouseScore()
  if (!Number.isInteger(level) || level < 1 || level > LEVELS) throw new RangeError('Неизвестная карта')
  const index = chapter(level)
  const [title, mode, tonic, metreIndex, course, motif] = themes[index]
  const [metre, barSeconds, rhythms] = metres[metreIndex]
  const scale = scales[mode]
  const slot = level - chapterRange(index).first
  // Перестановка 20 клеток (7 взаимно просто с 20), не случайный подбор.
  const cell = (slot * 7 + index * 11) % 20
  const call = cell % calls.length
  const rhythm = Math.floor(cell / calls.length)
  const roots = courses[(course + call) % courses.length]
  const events = []
  const harmony = roots.map((root, bar) => {
    const start = bar * BAR
    const chord = [root, root + 2, root + 4].map((n) => degree(scale, n))
    const mid = fold(tonic + chord[0], tonic - 3)
    const tail = bar === roots.length - 1
    const swells = metreIndex === 2 || (call === 2 && bar % 2)

    events.push([BASS, start + 1, swells ? 11 : tail ? 19 : 21, mid - 12, 0.91])
    if (swells) events.push([BASS, start + 12, tail ? 8 : 10, fold(tonic + chord[2], tonic - 3) - 12, 0.57])
    const reply = bar === 2 || bar === 5 || ((bar + call) % 3 === 1 && !tail)
    if (reply) {
      events.push([ECHO, start + 8, 13, fold(tonic + chord[1], tonic + 4), 0.56])
      events.push([ECHO, start + 12 + metreIndex, 8, fold(tonic + chord[2], tonic + 6), 0.43])
    }

    const signature = bar === 0 || bar === 4
    const phrase = tail
      ? [4, 2, 0]
      : signature
        ? calls[(call + (bar === 4 ? 1 : 0)) % calls.length].map((i) => motif[i])
        : answers[(call + bar + mode) % answers.length]
    const beats = tail ? [0, 7, 14] : rhythms[(rhythm + bar + (signature ? 0 : call)) % rhythms.length]
    for (const [i, pitch] of phrase.entries()) {
      const step = beats[i]
      const next = beats[i + 1] ?? (tail ? 22 : 24)
      const span = Math.max(2, next - step - (tail ? 0 : 1))
      const note = fold(tonic + degree(scale, root + pitch), tonic + 7)
      events.push([LEAD, start + step, span, note, i === 0 ? 1 : i === 2 ? 0.83 : 0.7])
    }
    return chord
  })
  return {
    title,
    metre,
    barSeconds,
    seconds: barSeconds * roots.length,
    color: (index + mode + metreIndex) % 3,
    surf: 289 + index * 73,
    harmony,
    events,
  }
}
