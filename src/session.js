import { boutique } from './boutique.js'
import { connect, storage } from './platform.js'
import { contract, win, LEGACY_LEVELS, LEVELS, chapterRange, chapter } from './campaign.js'
import { makeSoundscape } from './sound.js'
import { logPanel, bindLog } from './logbook.js'
import { TRIAL_SCORE } from './sea-score.js'
import { shield } from './port-art.js'
export const $ = (id) => document.getElementById(id)
export function button(id, text, cls = '') {
  return `<button data-act="${id}" class="${cls}">${text}</button>`
}
function trialHint(lost) {
  if (!lost) return 'Наметьте два подхода к маякам. Можно ли взять второй, не перебрасывая флот с первого?'
  if (lost.kind === 3)
    return 'Перед выходом из крепости сравните варианты «Весь флот» и «Половина» в «Разведке». Строка «Останется дома» покажет, сколько кораблей будет защищать порт.'
  return 'Откройте «Разведку» кнопкой с глазом. Если прогноз предупреждает о потере гавани, проверьте другой маршрут или размер флота до отправки.'
}
export async function session(options) {
  const modal = $('modal'),
    root = $('game')
  const audio = makeSoundscape()
  let store,
    sdk,
    game,
    finished = false,
    resultOpen = false,
    pending = false,
    started = false,
    scoreLevel = 1,
    active = false,
    ready = false,
    unfocused = false
  const holds = new Set()
  const api = {
    get data() {
      return store.state
    },
    get active() {
      return active
    },
    get effect() {
      return !!sdk.effect && !store.state.hideEffect
    },
    get skin() {
      return store.state.skin === 4 && !sdk.premium ? 0 : store.state.skin
    },
    save: (flush = false) => store.persist(flush),
    start,
    resume,
    finish,
    finishTrial,
    menu,
    stages,
    shop,
    cue: audio.play,
    mute,
    inspect(content, handlers, focus) {
      if (pending || (!active && (!modal.open || !modal.querySelector('.route-card')))) return
      const discard = () => {
        resume()
        handlers.discard()
      }
      show('Разведка маршрута', content, { ...handlers, discard }, discard)
      modal.querySelector('[data-act="' + focus + '"]').focus()
    },
    attach(value) {
      game = value
      // В соцсетях до первого выбора виден старт, а не уже запущенная партия.
      const social = ['vk', 'ok', 'vk-paid', 'ok-paid'].includes(import.meta.env.MODE)
      load(true, social)
      sdk.ready()
      ready = true
      if (!sdk.recoveryPending && sdk.web && sdk.notice) shop(menu, sdk.notice)
      else if (!sdk.recoveryPending && sdk.web && location.hash === '#store')
        shop(menu, 'Проверьте статус покупки')
      sync(true)
    },
  }
  function sync(rewind = false) {
    // load() подготавливает поле до ready. Не отправляем события партии раньше сигнала готовности.
    if (!sdk || !game || !ready) return
    const locked = holds.size > 0 || document.hidden
    root.inert = locked
    modal.inert = locked
    const running = !locked && !unfocused && !modal.open && !finished && started && !sdk.recoveryPending
    // У результата звучит только короткая каденция. В меню, разведке,
    // при рекламе и в скрытой вкладке молчат обе шины.
    audio.update(
      running ? 'play' : !locked && !unfocused && resultOpen && modal.open ? 'result' : 'silent',
      api.data,
      scoreLevel,
      rewind
    )
    if (active === running) return
    active = running
    game.focus?.(running)
    sdk.gameplay(running)
  }
  function hold(k, yes) {
    if (yes) holds.add(k)
    else holds.delete(k)
    sync()
  }
  function mute() {
    api.data.sound = !api.data.sound
    api.save()
    sync()
    game.refresh?.()
  }
  function start() {
    started = true
    modal.close()
    sync()
  }
  function load(restore = false, lobby = false) {
    modal.close()
    finished = resultOpen = false
    started = !!options.immediate
    if (!restore) api.data.run = null
    game.load(api.data.level, restore ? api.data.run : null)
    scoreLevel = api.data.level
    if (!restore) api.save(true)
    if (sdk.recoveryPending) {
      show(
        'Ожидаем синхронизацию',
        '<p>Облачная копия пока не подтверждает ваш прогресс. Партия и награды остались на этом устройстве. Игра не будет перезаписывать сохранение или проводить покупки до проверки.</p>' +
          button('reload', 'Проверить ещё раз', 'primary'),
        { reload: () => location.reload() }
      )
    } else if (lobby) menu('', true)
    sync(true)
  }
  function show(title, content, handlers, back, result = false) {
    if (pending) return
    resultOpen = result
    modal.innerHTML = `<h2 id="modal-title">${title}</h2>${content}`
    modal.onclick = (e) => {
      const action = e.target.closest('button')?.dataset.act
      if (action && !pending && Object.hasOwn(handlers, action)) handlers[action]()
    }
    modal.oncancel = (e) => {
      e.preventDefault()
      if (!pending) back?.()
    }
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
    sync()
  }
  function resume() {
    modal.close()
    resultOpen = false
    sync()
  }
  function logButton() {
    return game.journal && (!game.moving || finished) ? button('log', 'Бортовой журнал') : ''
  }
  function journal(back) {
    if (!game.journal) return
    const returnTo = () => {
      back()
      modal.querySelector('[data-act=log]')?.focus()
    }
    show(
      'Бортовой журнал',
      logPanel + button('back', finished ? 'К итогу' : 'В меню', 'primary'),
      { back: returnTo },
      returnTo
    )
    bindLog(modal, game.journal)
  }
  function trialBrief() {
    if (game.moving) return
    show(
      'Два маяка',
      '<p class="watch-order">За шесть ходов зажгите два маяка и сохраните оба порта.</p>' +
        '<p>◆ Оба маяка под вашим флагом сразу дают победу, даже на шестом ходу.</p>' +
        `<p>${shield} Не отдавайте крепость и гавань. Знак ⚠ на маршруте означает потерю порта.</p>` +
        '<p class="trial-note">Пропуск и верфь тоже тратят ход. Старт фиксирован. Без наград и записи в кампанию.</p>' +
        button('begin', 'Начать испытание', 'primary') +
        button('back', 'Назад'),
      { begin: startTrial, back: () => menu() },
      () => menu()
    )
    modal.querySelector('[data-act=begin]').focus({ preventScroll: true })
  }
  function startTrial() {
    modal.close()
    finished = resultOpen = false
    started = true
    scoreLevel = TRIAL_SCORE
    game.startTrial()
    sync(true)
    $('i0').focus({ preventScroll: true })
  }
  function returnToCampaign() {
    load(true)
    $('menu').focus({ preventScroll: true })
  }
  function trialMenu() {
    show(
      'Два маяка',
      '<p>Зажгите оба маяка за шесть ходов. Не отдавайте крепость и гавань.</p>' +
        button('play', 'Продолжить', 'primary') +
        button('retry', 'С начала испытания') +
        button('campaign', 'Вернуться в кампанию') +
        logButton() +
        button('sound', api.data.sound ? 'Звук включён' : 'Звук выключен') +
        button('audio', 'Музыка и эффекты') +
        '<p class="trial-note">При выходе сохранится только партия кампании.</p>',
      {
        play: resume,
        retry: startTrial,
        campaign: returnToCampaign,
        log: () => journal(trialMenu),
        sound: () => {
          mute()
          trialMenu()
        },
        audio: () => audioSettings(),
      },
      resume
    )
    modal.querySelector('[data-act=play]').focus()
  }
  function finishTrial({ lost, lit, result }, turns) {
    if (finished || !game.inTrial) return
    finished = true
    const won = result === 1
    const reason = won
      ? 'Крепость и гавань под вашей защитой.'
      : lost
        ? `${lost.label} потеряна.`
        : 'Оба родных порта удержаны. Не хватило маяков.'
    const actions =
      button('retry', 'Повторить испытание', 'primary') + button('campaign', 'Вернуться в кампанию')
    const coach = won
      ? ''
      : `<details class="trial-coach"><summary>Что попробовать</summary><p>${trialHint(lost)}</p></details>`
    const outcome = () =>
      show(
        won ? 'Оба маяка горят!' : lost ? 'Порт потерян' : 'Ходы закончились',
        `<p class="watch-order">◆ Маяки ${lit}/2 · Ходов ${turns}/6</p><p>${reason}</p>` +
          (won
            ? actions + logButton()
            : `<div class="trial-result-actions">${actions}</div><div class="trial-log-row">${coach}${button('log', 'Ходы')}</div>`),
        { retry: startTrial, campaign: returnToCampaign, log: () => journal(outcome) },
        returnToCampaign,
        true
      )
    outcome()
    audio.play(won ? 'win' : 'loss')
  }
  function finish(stars, summary, achieved = false) {
    if (finished) return
    finished = true
    const s = api.data
    s.run = null
    const base = stars ? win(s, stars) : 0
    const extra = contract(s, stars && achieved)
    const earned = base + extra
    api.save(true)
    const complete = s.level === LEVELS && stars
    const title = complete ? options.final : stars ? options.success : options.loss
    const actions = {
      again: () => load(),
      next: () => {
        s.level++
        load()
      },
      levels: () => stages(chapter(s.level), result),
      shop: () => shop(result),
      log: () => journal(result),
    }
    function result() {
      const medals = stars
        ? `<div class="medals" aria-label="${stars} из 3">${'★'.repeat(stars)}<span>${'★'.repeat(3 - stars)}</span></div>`
        : ''
      show(
        title,
        medals +
          (extra ? '<p class="badge-win">◆ Задание выполнено · +20</p>' : '') +
          `<p>${summary}${earned ? ' · +' + earned + ' ' + options.coin : ''}</p>` +
          (stars && !complete
            ? button('next', s.level === LEGACY_LEVELS ? 'К новым экспедициям' : options.next, 'primary')
            : '') +
          button('again', 'Ещё раз', stars ? '' : 'primary') +
          button('levels', options.map) +
          button('shop', sdk.web ? 'Профиль и магазин' : options.shop) +
          logButton(),
        actions,
        undefined,
        true
      )
    }
    result()
    audio.play(stars ? 'win' : 'loss')
  }
  function stages(page = chapter(api.data.level), back = menu) {
    const pages = options.chapters.length
    const frontier = Math.min(LEVELS, api.data.stars.length + 1)
    const { first, count } = chapterRange(page)
    const handlers = {
      prev: () => stages((page + pages - 1) % pages, back),
      next: () => stages((page + 1) % pages, back),
      frontier: () => stages(chapter(frontier), back),
      back,
    }
    const levels = Array.from({ length: count }, (_, i) => {
      const level = first + i
      if (level > frontier) return `<button disabled aria-label="Этап ${level}, закрыт">${level}</button>`
      handlers[level] = () => {
        if (level === api.data.level && !finished) {
          resume()
          return
        }
        const go = () => {
          api.data.level = level
          load()
        }
        if (started && !finished)
          show(
            'Сменить этап?',
            `<p>Текущая партия завершится.</p>` +
              button('yes', 'Перейти', 'primary') +
              button('no', 'Отмена'),
            { yes: go, no: () => stages(page, back) },
            () => stages(page, back)
          )
        else go()
      }
      return button(
        level,
        level + '<small>' + '★'.repeat(api.data.stars[level - 1] || 0) + '</small>',
        (api.data.level === level ? 'primary' : '') + (api.data.medals?.includes(level) ? ' contract' : '')
      )
    }).join('')
    show(
      options.map,
      `<div class="pages">${button('prev', '‹')}<b><small>Глава ${page + 1} / ${pages}</small>${options.chapters[page]}</b>${button('next', '›')}</div>` +
        (options.tips?.[page] ? `<p class="voyage-tip">${options.tips[page]}</p>` : '') +
        `<div class="levels">${levels}</div><p>◆ Печати гильдии · ${api.data.medals?.length || 0} / ${LEVELS}</p>` +
        (page !== chapter(frontier) ? button('frontier', 'К последнему открытому этапу · ' + frontier) : '') +
        button('back', 'Назад'),
      handlers,
      back
    )
    for (const el of modal.querySelectorAll('.levels [data-act]')) {
      const n = Number(el.dataset.act)
      const stars = api.data.stars[n - 1] || 0
      el.setAttribute(
        'aria-label',
        `Этап ${n}, звёзд: ${stars} из 3${api.data.medals?.includes(n) ? ', печать гильдии' : ''}`
      )
      if (n === api.data.level) el.setAttribute('aria-current', 'step')
    }
    modal.querySelector('[data-act=prev]').setAttribute('aria-label', 'Предыдущая глава')
    modal.querySelector('[data-act=next]').setAttribute('aria-label', 'Следующая глава')
  }
  async function outside(work, after) {
    if (pending) return
    pending = true
    hold('external', true)
    let message
    try {
      message = await work()
    } catch {
      message = 'Действие отменено или недоступно'
    } finally {
      pending = false
      hold('external', false)
    }
    after(message)
  }
  function shop(back = menu, message = '') {
    const prices = [0, 50, 120, 240]
    const s = api.data
    const actions = { back }
    const cabinet = boutique({
      sdk,
      save: s,
      actions,
      button,
      run: (fn) =>
        outside(fn, (m) => {
          game.refresh?.()
          shop(back, m)
        }),
      redraw: () => {
        game.refresh?.()
        shop(back)
      },
      store: api.save,
    })
    const skins = options.skins
      .map((name, i) => {
        if (i === 4 && !sdk.product && !sdk.premium) return ''
        const owned = i === 4 ? sdk.premium : s.owned.includes(i)
        actions[i] = () => {
          if (i === 4 && !owned) {
            cabinet.primary()
            return
          }
          if (!owned) {
            if (s.credits < prices[i])
              return shop(back, 'Нужно ещё ' + (prices[i] - s.credits) + ' ' + options.coin)
            s.credits -= prices[i]
            s.owned.push(i)
          }
          s.skin = i
          api.save()
          game.refresh?.()
          shop(back)
        }
        return button(
          i,
          `<b style="--swatch:${options.colors[i]}">${name}</b><span>${api.skin === i ? 'Выбрано' : owned ? 'Выбрать' : i === 4 ? '<span id="price"></span>' : prices[i] + ' ' + options.coin}</span>`,
          'item'
        )
      })
      .join('')
    actions.ad = () =>
      outside(
        async () => {
          if (!(await sdk.ad())) return 'Просмотр не завершён'
          s.credits += 40
          api.save(true)
          return 'Награда получена'
        },
        (m) => shop(back, m)
      )
    show(
      options.shop,
      `<p>${s.credits} ${options.coin} · ${options.skinLabel}</p>${skins}<p role="status">${message || 'За каждую новую звезду вы получаете 10 ' + options.coin}</p>` +
        cabinet.html +
        (sdk.ad ? button('ad', 'Смотреть рекламу · +40 ' + options.coin) : '') +
        button('back', 'Назад', 'primary'),
      actions,
      back
    )
    cabinet.fill()
  }
  function menu(message = '', lobby = false) {
    if (!game || finished || pending) return
    if (game.inTrial) return trialMenu()
    const who = sdk.service
      ? sdk.service + ' · ' + (sdk.authorized ? sdk.name || 'Вход выполнен' : 'Гость')
      : 'Прогресс на этом устройстве'
    const auth = sdk.login
      ? '<p>Продолжайте на других устройствах. При входе загрузится сохранение аккаунта.</p>' +
        button('login', 'Войти с Яндекс ID')
      : sdk.profile && !sdk.name
        ? button('profile', 'Показать имя из профиля')
        : ''
    show(
      options.title,
      button(
        'play',
        lobby && !api.data.run && api.data.level === 1 && !api.data.stars.length
          ? 'Начать игру'
          : started
            ? 'Продолжить'
            : 'К игре',
        'primary'
      ) +
        (lobby ? '<p>Выберите свой порт и нажмите на соседний по пунктиру, чтобы отправить флот.</p>' : '') +
        '<nav class="voyage-menu" aria-label="Экспедиция">' +
        button('map', options.map) +
        (game.moving
          ? '<button disabled>Испытание доступно после хода</button>'
          : button('trial', 'Испытание · Два маяка', 'trial-link')) +
        logButton() +
        button('shop', sdk.web ? 'Профиль и магазин' : options.shop) +
        '</nav><div class="ship-tools">' +
        button('help', 'Как играть') +
        button('sound', api.data.sound ? 'Звук включён' : 'Звук выключен') +
        button('audio', 'Музыка и эффекты') +
        button('restart', 'Начать заново') +
        '</div>' +
        `<p id="who"></p>${auth}<p role="status">${message}</p>`,
      {
        play: resume,
        map: () => stages(),
        trial: trialBrief,
        restart: () => {
          // Отмена возвращает в то же меню; до подтверждения не трогаем партию и сохранение.
          const stay = () => {
            menu('', lobby)
            modal.querySelector('[data-act=restart]').focus()
          }
          show(
            'Начать бухту заново?',
            '<p>Текущий ход и положение флота будут сброшены. Открытые этапы и награды сохранятся.</p>' +
              button('keep', 'Оставить партию', 'primary') +
              button('reset', 'Начать заново'),
            { keep: stay, reset: () => load() },
            stay
          )
          modal.querySelector('[data-act=keep]').focus()
        },
        log: () => journal(menu),
        shop: () => shop(),
        sound: () => {
          mute()
          menu()
        },
        audio: () => audioSettings(),
        help: () =>
          show(
            'Как играть',
            options.help + button('back', 'Понятно', 'primary'),
            { back: () => menu() },
            () => menu()
          ),
        profile: () => outside(async () => ((await sdk.profile()) ? '' : 'Имя недоступно'), menu),
        login: () =>
          outside(
            async () => {
              if (!(await sdk.login())) return 'Вход отменён'
              const prev = api.data
              store.dispose()
              store = storage(sdk)
              if (!store.existing) {
                Object.assign(api.data, prev)
                api.save(true)
              }
              return 'ok'
            },
            (msg) => {
              if (msg === 'ok') load(true)
              else menu(msg)
            }
          ),
      },
      resume
    )
    $('who').textContent = sdk.saveBlocked
      ? 'Хранилище новой версии не читается. Игра не перезапишет ваш прогресс.'
      : sdk.conflict
        ? 'Профиль обновлён на другом устройстве. Перезапустите игру.'
        : who
  }
  function audioSettings(focus = 'music') {
    const line = (kind, label) => {
      const on = api.data[kind] !== false
      return `<button data-act="${kind}" aria-pressed="${on}">${label}: ${on ? 'вкл.' : 'выкл.'}</button>`
    }
    const toggle = (kind) => {
      api.data[kind] = api.data[kind] === false
      api.save()
      audioSettings(kind)
    }
    show(
      'Музыка и эффекты',
      line('music', 'Музыка и море') +
        line('effects', 'Звуки игры') +
        '<p>Общий звук переключается в меню или клавишей M.</p>' +
        button('back', 'Назад', 'primary'),
      { music: () => toggle('music'), effects: () => toggle('effects'), back: () => menu() },
      () => menu()
    )
    modal.querySelector('[data-act="' + focus + '"]')?.focus()
  }
  // Не снимаем паузу SDK, меню или рекламы при возврате из истории.
  window.addEventListener('pagehide', () => hold('page', true))
  window.addEventListener('pageshow', () => {
    hold('visibility', document.hidden)
    hold('page', false)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && active && !options.immediate) menu()
    hold('visibility', document.hidden)
  })
  // Переключение между окнами не всегда скрывает вкладку. Не делаем iframe
  // inert при одном blur: иначе клик не вернёт фокус. SDK и меню независимы.
  window.addEventListener('blur', () => {
    if (active && !options.immediate) menu()
    unfocused = true
    sync()
  })
  window.addEventListener('focus', () => {
    unfocused = false
    sync()
  })
  document.addEventListener('contextmenu', (e) => e.preventDefault())
  function audioUnlock(event) {
    if (store && event.isTrusted && !event.repeat) audio.unlock()
  }
  document.addEventListener('pointerdown', audioUnlock, true)
  document.addEventListener('pointerup', audioUnlock, true)
  addEventListener('keydown', (e) => {
    audioUnlock(e)
    // Иначе автоповтор Escape закроет новое окно штатным действием браузера.
    if (modal.open && e.key === 'Escape' && e.repeat) e.preventDefault()
    if (modal.open || !game || e.repeat || holds.size) return
    if (e.key === 'Escape' || e.code === 'KeyP') {
      // Не дать тому же Escape тут же закрыть только что открытый диалог.
      e.preventDefault()
      menu()
    }
    if (e.code === 'KeyM') mute()
  })
  sdk = await connect(hold)
  store = storage(sdk)
  if (document.hidden) hold('visibility', true)
  $('menu').onclick = () => menu()
  return api
}
