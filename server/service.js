import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { providers } from './identity.js'
import { DatabaseSync } from 'node:sqlite'
import { BALANCE, GAME, PRODUCT, catalog, ids } from '../src/product.js'
import { LEGACY_LEVELS, readSave } from '../src/campaign.js'

export class Failure extends Error {
  constructor(status, code) {
    super('Request refused')
    this.status = status
    this.code = code
  }
}
export function check(value, status = 400, code = 1001) {
  if (!value) throw new Failure(status, code)
}
export const random = () => randomBytes(24).toString('base64url')
export const digest = (value) => createHash('sha256').update(value).digest('hex')
const mac = (secret, text) => createHmac('sha256', secret).update(text).digest('base64url')
const id = (v) => typeof v === 'string' && /^[1-9]\d{0,19}$/.test(v)
export const matches = (a, b) =>
  typeof a === 'string' &&
  /^[a-zA-Z0-9_-]+$/.test(a) &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))
export function parseFields(text) {
  check(typeof text === 'string' && text.length <= 16384)
  const o = Object.create(null)
  for (const [k, v] of new URLSearchParams(text)) {
    check(/^[A-Za-z0-9_]+$/.test(k) && !Object.hasOwn(o, k))
    o[k] = v
  }
  return o
}
function signature(data, secret) {
  const keys = Object.keys(data)
    .filter((k) => k !== 'sig')
    .sort()
  const message = keys.map((k) => k + '=' + data[k]).join('')
  check(
    secret &&
      matches(
        data.sig,
        createHash('md5')
          .update(message + secret)
          .digest('hex')
      ),
    401,
    104
  )
}
export function createService(env, { clock = Date.now, legacy, web, transport } = {}) {
  const mode = env.VK_MODE || 'off',
    app = env.VK_APP_ID,
    secret = env.VK_SECRET || env.VK_APP_SECRET
  const okApp = env.OK_APP_ID,
    okSecret = env.OK_USE_VK_SECRET === '1' ? secret : env.OK_APP_SECRET
  const testers = new Set(
    (env.VK_TESTERS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  )
  check(['test', 'live', 'off'].includes(mode) && env.VK_DATABASE)
  if (mode === 'live') check(env.VK_DATABASE !== ':memory:' && !env.VK_DATABASE.includes('mode=memory'))
  if (app || mode !== 'off') check(id(app) && secret?.length >= 8)
  if (mode === 'test') check(testers.size && [...testers].every((t) => /^(ok|vk):[1-9]\d{0,19}$/.test(t)))
  const prices = {}
  for (const network of ['vk', 'ok']) {
    const raw = env['VK_PRICES_' + network.toUpperCase()]
    if (mode === 'off' || !raw) continue
    const list = JSON.parse(raw)
    check(
      list &&
        Object.keys(list).length &&
        Object.keys(list).every(
          (k) => ids.includes(k) && Number.isSafeInteger(list[k]) && list[k] > 0 && list[k] <= 10000
        )
    )
    if (network === 'ok')
      check(
        id(okApp) &&
          okApp !== app &&
          okSecret?.length >= 8 &&
          /^[a-zA-Z0-9_-]{8,128}$/.test(env.OK_APP_KEY || '')
      )
    prices[network] = list
  }
  if (mode !== 'off') check(Object.keys(prices).length)
  const identity = providers(env, clock, transport)
  const db = new DatabaseSync(env.VK_DATABASE)
  db.exec(`PRAGMA busy_timeout=3500;
 CREATE TABLE IF NOT EXISTS web_links(
 scope TEXT NOT NULL, provider TEXT NOT NULL, account TEXT NOT NULL, k TEXT NOT NULL,
 PRIMARY KEY(scope,provider,account), UNIQUE(k,provider));
 CREATE TABLE IF NOT EXISTS ok_owners(k TEXT PRIMARY KEY, app TEXT NOT NULL, owner TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS profiles(k TEXT PRIMARY KEY, rev INTEGER DEFAULT 0, data TEXT, reserve INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, k TEXT, valid INTEGER, payer TEXT);
 CREATE TABLE IF NOT EXISTS payments(
 id INTEGER PRIMARY KEY, item TEXT UNIQUE NOT NULL, k TEXT NOT NULL, sku TEXT NOT NULL,
 amount INTEGER NOT NULL, price INTEGER NOT NULL, created INTEGER NOT NULL, provider TEXT NOT NULL,
 payer TEXT, invoice TEXT UNIQUE, quote TEXT, tx TEXT, status TEXT DEFAULT 'new',
 UNIQUE(provider,tx),UNIQUE(provider,quote));
 CREATE UNIQUE INDEX IF NOT EXISTS web_pending ON payments(k,sku) WHERE invoice IS NOT NULL AND status='new';
 CREATE INDEX IF NOT EXISTS payment_user ON payments(k,created);
 CREATE TABLE IF NOT EXISTS transfers(k TEXT,req TEXT,rev INTEGER,PRIMARY KEY(k,req));`)
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const x = fn()
      db.exec('COMMIT')
      return x
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  const profile = (k) => get('SELECT * FROM profiles WHERE k=?', k)
  const item = (key) => get('SELECT * FROM payments WHERE item=?', key)
  function context(k, payer) {
    const [game, network, scope, owner, uid] = k.split(':')
    check(game === GAME, 401)
    if (network === 'web') {
      check(web && scope === web.scope && owner === 'site', 401)
      return { k, network, scope, uid, prices: web.offers(uid) }
    }
    check(
      owner === app &&
        scope === (mode === 'test' && testers.has(network + ':' + uid) ? 'test' : 'live') &&
        ['ok', 'vk'].includes(network),
      401
    )
    if (network === 'ok') {
      const claim = get('SELECT * FROM ok_owners WHERE k=?', k)
      check(claim && claim.app === okApp, 401)
    }
    const allowed = mode === 'live' || scope === 'test'
    const available = allowed && (network !== 'ok' || payer)
    return { network, scope, k, payer, uid, prices: available ? prices[network] || {} : {} }
  }
  // Истечение окна запроса цены не доказывает отмену уже согласованной оплаты.
  function awaiting(u, sku, except = '') {
    if (u.network === 'web' || catalog[sku].amount) return false
    return (
      (u.network === 'vk' && sku === PRODUCT && legacy?.pending(u.uid)) ||
      !!get(
        "SELECT 1 FROM payments WHERE k=? AND sku=? AND status='new' AND quote IS NOT NULL AND item<>?",
        u.k,
        sku,
        except
      )
    )
  }
  function state(u, key) {
    const { k, network, scope, uid } = u
    const owned = db
      .prepare("SELECT DISTINCT sku FROM payments WHERE k=? AND status='paid' AND amount=0")
      .all(k)
      .map((row) => row.sku)
    if (legacy && network === 'vk' && legacy.has(uid) && !owned.includes(PRODUCT)) owned.push(PRODUCT)
    const row = key && item(key)
    const pending = get(
      "SELECT item FROM payments WHERE k=? AND status='new' AND quote IS NOT NULL AND created>? ORDER BY created DESC LIMIT 1",
      k,
      clock() - 900000
    )
    const offers = { ...u.prices }
    const pendingItems = ids.filter((sku) => awaiting(u, sku))
    for (const sku of pendingItems) delete offers[sku]
    // Закрытые неоплаченные попытки остаются в БД для сверки, не в списке покупок.
    const history = db
      .prepare(
        "SELECT sku,price,status,created FROM payments WHERE k=? AND status!='cancelled' ORDER BY id DESC LIMIT 10"
      )
      .all(k)
    const linked =
      network === 'web'
        ? db
            .prepare('SELECT provider FROM web_links WHERE k=?')
            .all(k)
            .map((x) => x.provider)
        : []
    return {
      history,
      pendingItems,
      linked,
      owned,
      network,
      test: scope === 'test',
      reserve: profile(k).reserve,
      prices: env.STOP_NEW_SALES === '1' ? {} : offers,
      paid: row?.k === k && row.status === 'paid',
      pending: !!pending,
    }
  }
  function session(launch) {
    const p = parseFields(launch)
    const canonical = Object.keys(p)
      .filter((k) => k.startsWith('vk_'))
      .sort()
      .map((k) => k + '=' + encodeURIComponent(p[k]))
      .join('&')
    check(app && p.vk_app_id === app && id(p.vk_user_id) && matches(p.sign, mac(secret, canonical)), 401)
    const net = p.vk_client || 'vk'
    check(net === 'ok' || net === 'vk', 401)
    const ms = net === 'ok' && /^\d{13}$/.test(p.vk_ts)
    check(
      (ms || /^\d{10}$/.test(p.vk_ts)) && Math.abs(Number(p.vk_ts) * (ms ? 1 : 1000) - clock()) <= 600000,
      401
    )
    const scope = mode === 'test' && testers.has(net + ':' + p.vk_user_id) ? 'test' : 'live'
    const k = [GAME, net, scope, app, p.vk_user_id].join(':')
    if (net === 'vk') {
      check(!p.vk_ok_app_id && !p.vk_ok_user_id && !p.vk_platform?.startsWith('ok'), 401)
      return issue(k)
    }
    check(id(okApp) && app !== okApp && p.vk_ok_app_id === okApp && id(p.vk_ok_user_id), 401)
    const owner = digest(okApp + ':' + p.vk_ok_user_id)
    const payer = okSecret ? mac(okSecret, okApp + ':' + p.vk_ok_user_id) : null
    // Не привязываем старый профиль по совпадению одного числового ID.
    // При отсутствии подписанного подтверждения нужна отдельная сверка.
    return transaction(() => {
      const previous = get('SELECT * FROM ok_owners WHERE k=?', k)
      if (previous) check(previous.app === okApp && matches(previous.owner, owner), 401)
      else {
        const saved = profile(k)
        if (saved?.data || saved?.reserve || get('SELECT 1 FROM payments WHERE k=?', k)) {
          check(
            payer &&
              get("SELECT 1 FROM payments WHERE k=? AND status='paid' AND payer=?", k, payer) &&
              !get('SELECT 1 FROM payments WHERE k=? AND payer IS NOT ?', k, payer),
            409
          )
        }
        run('INSERT INTO ok_owners(k,app,owner) VALUES(?,?,?)', k, okApp, owner)
      }
      return issue(k, payer)
    })
  }
  function issue(k, payer = null) {
    const u = context(k, payer),
      token = random()
    run('DELETE FROM sessions WHERE valid<=?', clock())
    run('INSERT OR IGNORE INTO profiles(k) VALUES (?)', k)
    run('INSERT INTO sessions VALUES(?,?,?,?)', digest(token), k, clock() + 43200000, payer)
    const row = profile(k)
    return {
      token,
      ...(u.network === 'web' ? { webId: u.uid, providers: identity.enabled } : {}),
      revision: row.rev,
      profile: JSON.parse(row.data),
      state: state(u),
    }
  }
  function authorized(token) {
    const s = get('SELECT * FROM sessions WHERE hash=? AND valid>?', digest(token || ''), clock())
    check(s, 401)
    return context(s.k, s.payer)
  }
  function save(u, { revision, profile: data, request }, withdraw) {
    return transaction(() => {
      const { k } = u,
        row = profile(k)
      if (withdraw) {
        check(typeof request === 'string' && /^[a-zA-Z0-9_-]{16,64}$/.test(request))
        const previous = get('SELECT rev FROM transfers WHERE k=? AND req=?', k, request)
        if (previous) {
          check(row.rev === previous.rev, 409)
          return { revision: row.rev, profile: JSON.parse(row.data), state: state(u) }
        }
        check(row.reserve >= 100, 409)
      }
      check(revision === row.rev, 409)
      const valid = readSave(data)
      check(valid && typeof data === 'object' && JSON.stringify(data).length < 50000)
      const previous = readSave(row.data)
      if (previous?.stars.length > LEGACY_LEVELS) {
        check(
          previous.stars.every((stars, id) => valid.stars[id] >= stars),
          409
        )
        check(previous.medals?.every((level) => valid.medals?.includes(level)) ?? true, 409)
      }
      if (withdraw) {
        check(Number.isSafeInteger(valid[BALANCE] + 100))
        valid[BALANCE] += 100
        run('INSERT INTO transfers VALUES(?,?,?)', k, request, revision + 1)
      }
      run(
        'UPDATE profiles SET rev=rev+1,data=?,reserve=reserve-? WHERE k=?',
        JSON.stringify(valid),
        withdraw ? 100 : 0,
        k
      )
      return withdraw
        ? { revision: revision + 1, profile: valid, state: state(u) }
        : { revision: revision + 1 }
    })
  }
  function checkout(u, { sku, price, codeSaved }) {
    return transaction(() => {
      check(env.STOP_NEW_SALES !== '1', 409)
      check(ids.includes(sku) && Object.hasOwn(u.prices, sku) && u.prices[sku] === price, 409)
      const s = state(u)
      check(!s.owned.includes(sku) && !s.pending && s.reserve >= 0 && s.prices[sku] === price, 409)
      if (u.network !== 'web' && !catalog[sku].amount) {
        // До ответа с ценой не открываем второе окно. Запрос до смены цены утратил силу.
        const existing = get(
          "SELECT * FROM payments WHERE k=? AND sku=? AND status='new' AND created>=? ORDER BY id DESC LIMIT 1",
          u.k,
          sku,
          clock() - 900000
        )
        if (existing) {
          check(!existing.quote && existing.price !== price && existing.payer === (u.payer || null), 409)
          run("UPDATE payments SET status='cancelled' WHERE item=? AND quote IS NULL", existing.item)
        }
      }
      check(get('SELECT count(*) n FROM payments WHERE k=? AND created>?', u.k, clock() - 60000).n < 12, 429)
      const key = 'g_' + randomBytes(16).toString('hex')
      const provider = [
        GAME,
        u.network,
        u.scope,
        u.network === 'web' ? web.login : u.network === 'ok' ? okApp : app,
      ].join(':')
      let invoice = null
      if (u.network === 'web') {
        check(codeSaved === true || s.linked.length > 0, 409)
        const existing = get("SELECT * FROM payments WHERE k=? AND sku=? AND status='new'", u.k, sku)
        if (existing) {
          check(existing.price === price && existing.provider === provider, 409)
          return { item: existing.item }
        }
        invoice = String(randomInt(10000000000000, 100000000000000))
      }
      run(
        'INSERT INTO payments(item,k,sku,amount,price,created,provider,payer,invoice) VALUES(?,?,?,?,?,?,?,?,?)',
        key,
        u.k,
        sku,
        catalog[sku].amount,
        price,
        clock(),
        provider,
        u.payer || null,
        invoice
      )
      return { item: key }
    })
  }
  function settle(row, tx, refund = false) {
    check(tx && (!row.tx || row.tx === tx))
    const target = refund ? 'refunded' : 'paid'
    if (row.status === target) return
    check(row.status === (refund ? 'paid' : 'new'))
    if (!refund) {
      check(!get('SELECT 1 FROM payments WHERE provider=? AND tx=?', row.provider, tx))
      if (!row.amount)
        check(!get("SELECT 1 FROM payments WHERE k=? AND sku=? AND status='paid'", row.k, row.sku))
    }
    run('UPDATE payments SET status=?,tx=? WHERE item=?', target, tx, row.item)
    run('UPDATE profiles SET reserve=reserve+? WHERE k=?', refund ? -row.amount : row.amount, row.k)
  }
  function vkCallback(p) {
    signature(p, secret)
    check(id(p.user_id) && p.receiver_id === p.user_id && /^g_[a-f0-9]{32}$/.test(p.item))
    const name = p.notification_type,
      quote = ['get_item', 'get_item_test'].includes(name)
    check(quote || ['order_status_change', 'order_status_change_test'].includes(name))
    return transaction(() => {
      const row = item(p.item)
      check(row)
      const u = context(row.k, row.payer)
      const ok = u.network === 'ok',
        native = ok && p.app_id === okApp && p.site?.toLowerCase() === 'ok'
      check(u.network === 'vk' || (ok && quote && okSecret && row.payer))
      check(
        (native || p.app_id === app) &&
          (!p.site || p.site.toLowerCase() === u.network) &&
          (!p.vk_client || p.vk_client === u.network)
      )
      check((native && quote && u.scope === 'test') || name.endsWith('_test') === (u.scope === 'test'))
      check((!native && u.uid === p.user_id) || (ok && row.payer === mac(okSecret, okApp + ':' + p.user_id)))
      const q = native && !p.order_id ? 'ok:' + row.item : p.order_id
      check((native && !p.order_id) || (id(q) && Number.isSafeInteger(+q)))
      check(!row.quote || row.quote === q)
      // Для цены действует короткое окно. Уже согласованное списание
      // завершаем по сохранённой сумме и заказу даже после остановки продаж.
      if (quote) {
        check(clock() - row.created <= 900000)
        if (!row.quote) {
          check(env.STOP_NEW_SALES !== '1' && u.prices[row.sku] === row.price, 409)
          check(!awaiting(u, row.sku, row.item), 409)
        }
        check(row.status === 'new' && !state(u).owned.includes(row.sku))
        check(
          !get('SELECT 1 FROM payments WHERE provider=? AND quote=? AND item!=?', row.provider, q, row.item)
        )
        run('UPDATE payments SET quote=? WHERE item=?', q, row.item)
        return {
          response: {
            item_id: ok ? row.item : row.sku,
            title: catalog[row.sku].name,
            price: row.price,
            expiration: 900,
          },
        }
      }
      check(
        row.quote === q &&
          [row.item, row.sku].includes(p.item_id) &&
          p.item_price === String(row.price) &&
          ['chargeable', 'refunded'].includes(p.status)
      )
      settle(row, q, p.status === 'refunded')
      return { response: { order_id: Number(q), app_order_id: row.id } }
    })
  }
  function okCallback(p) {
    signature(p, okSecret)
    check(okApp && env.OK_APP_KEY && p.application_key === env.OK_APP_KEY && p.method === 'callbacks.payment')
    check(id(p.uid) && id(p.transaction_id) && /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(p.transaction_time))
    check(
      !p.session_key &&
        !p.access_token &&
        !p.product_option &&
        (!p.extra_attributes || p.extra_attributes === '{}') &&
        (!p.currency || p.currency.toLowerCase() === 'ok')
    )
    return transaction(() => {
      const row = item(p.product_code || '')
      check(
        row?.quote && row.price.toString() === p.amount && row.payer === mac(okSecret, okApp + ':' + p.uid)
      )
      const u = context(row.k, row.payer)
      check(u.network === 'ok' && row.provider === [GAME, 'ok', u.scope, okApp].join(':'))
      if (row.status === 'refunded') check(row.tx === p.transaction_id)
      else settle(row, p.transaction_id)
      return true
    })
  }
  function api(route, body, token) {
    if (route === 'session') return session(body.launch)
    if (route === 'web-options' && web) return { providers: identity.enabled }
    if (route === 'web-resume' && web) {
      const u = authorized(token)
      check(u.network === 'web', 401)
      const row = profile(u.k)
      return {
        token,
        webId: u.uid,
        providers: identity.enabled,
        revision: row.rev,
        profile: JSON.parse(row.data),
        state: state(u),
      }
    }
    if (route === 'web-logout' && web) {
      check(authorized(token).network === 'web', 401)
      run('DELETE FROM sessions WHERE hash=?', digest(token))
      return { ok: true }
    }
    if (web && ['web-begin', 'web-finish'].includes(route)) {
      const owner = token ? authorized(token) : null
      check(
        !owner ||
          (owner.network === 'web' && typeof body.key === 'string' && matches(digest(body.key), owner.uid)),
        401
      )
      if (route === 'web-begin') return identity.begin(body.provider, owner?.k)
      return identity.finish(body, owner?.k).then(({ provider, account }) =>
        transaction(() => {
          const linked = get(
            'SELECT k FROM web_links WHERE scope=? AND provider=? AND account=?',
            web.scope,
            provider,
            account
          )
          if (owner) {
            check(authorized(token).k === owner.k, 401)
            check(!linked || linked.k === owner.k, 409)
            const existing = get('SELECT account FROM web_links WHERE k=? AND provider=?', owner.k, provider)
            check(!existing || existing.account === account, 409)
            if (!linked) run('INSERT INTO web_links VALUES(?,?,?,?)', web.scope, provider, account, owner.k)
            return { linked: true }
          }
          check(linked && profile(linked.k), 404)
          return issue(linked.k)
        })
      )
    }
    if (route === 'web-unlink' && web) {
      const u = authorized(token)
      check(u.network === 'web' && typeof body.key === 'string' && matches(digest(body.key), u.uid), 401)
      check(['vk', 'yandex'].includes(body.provider))
      return transaction(() => {
        run('DELETE FROM web_links WHERE k=? AND provider=?', u.k, body.provider)
        run('DELETE FROM sessions WHERE k=? AND hash<>?', u.k, digest(token))
        return { ok: true }
      })
    }
    if (route === 'web-session' && web) {
      const key = body.create === true ? random() : body.key
      check(typeof key === 'string' && /^[a-zA-Z0-9_-]{32}$/.test(key))
      const k = [GAME, 'web', web.scope, 'site', digest(key)].join(':')
      check(body.create === true || profile(k), 401)
      return transaction(() => {
        if (body.create === true && body.guest != null) {
          const guest = readSave(body.guest)
          check(guest && typeof body.guest === 'object' && JSON.stringify(guest).length < 50000)
          run('INSERT INTO profiles(k,rev,data) VALUES(?,1,?)', k, JSON.stringify(guest))
        }
        return { ...issue(k), key }
      })
    }
    const u = authorized(token)
    if (route === 'state') return state(u, body.item)
    if (route === 'save' || route === 'withdraw') return save(u, body, route === 'withdraw')
    if (route === 'checkout') {
      if (u.network === 'web') web.validate(body)
      const sale = checkout(u, body)
      return u.network === 'web' ? web.form(item(sale.item), body) : sale
    }
    throw new Failure(404)
  }
  function webResult(p) {
    check(web, 404)
    return transaction(() => {
      const row = item(p.Shp_order || '')
      check(row && row.provider === [GAME, 'web', web.scope, web.login].join(':'))
      const tx = web.verify(p, row)
      if (row.status === 'refunded') check(row.tx === tx)
      else settle(row, tx)
      return 'OK' + tx
    })
  }
  // Не является HTTP-методом. Оператор сначала проверяет полный возврат
  // у провайдера и сверяет все реквизиты. Деньги эта операция не переводит.
  function recordRefund({ network, scope, item: key, tx, price, sku, confirmed }) {
    check(env.STOP_NEW_SALES === '1' && confirmed === 'full-refund-verified')
    check(network === 'ok' || network === 'web')
    check(typeof key === 'string' && id(tx) && ids.includes(sku) && Number.isSafeInteger(price))
    return transaction(() => {
      const row = item(key)
      check(row && row.tx === tx && row.price === price && row.sku === sku)
      const u = context(row.k, row.payer)
      check(u.network === network && u.scope === scope)
      const seller = network === 'web' ? web.login : okApp
      check(row.provider === [GAME, network, scope, seller].join(':'))
      settle(row, tx, true)
      return { status: 'refunded' }
    })
  }
  // Только для терминального отказа, сверенного оператором у провайдера.
  // Не вызывается из HTTP, клиентского события отмены или таймера.
  function recordCancellation({ network, scope, item: key, quote, price, sku, confirmed }) {
    check(env.STOP_NEW_SALES === '1' && confirmed === 'unpaid-cancellation-verified')
    if (network === 'vk-legacy') {
      check(env.VK_LEGACY === '1' && app && mode === scope && mode !== 'off' && sku === PRODUCT)
      check(id(key) && id(quote) && Number.isSafeInteger(price))
      return transaction(() => {
        const row = get(
          'SELECT * FROM orders WHERE app=? AND env=? AND id=? AND external_id=?',
          app,
          mode,
          key,
          quote
        )
        check(row && row.price === price && ['new', 'cancelled'].includes(row.status))
        run("UPDATE orders SET status='cancelled' WHERE id=?", row.id)
        return { status: 'cancelled' }
      })
    }
    check(['vk', 'ok'].includes(network) && ids.includes(sku) && !catalog[sku].amount)
    check(typeof key === 'string' && typeof quote === 'string' && quote && Number.isSafeInteger(price))
    return transaction(() => {
      const row = item(key)
      check(row && row.sku === sku && row.quote === quote && row.price === price && !row.tx)
      const u = context(row.k, row.payer)
      check(u.network === network && u.scope === scope)
      check(row.provider === [GAME, network, scope, network === 'ok' ? okApp : app].join(':'))
      check(['new', 'cancelled'].includes(row.status))
      run("UPDATE payments SET status='cancelled' WHERE item=?", key)
      return { status: 'cancelled' }
    })
  }
  return { api, vkCallback, okCallback, webResult, recordRefund, recordCancellation, close: () => db.close() }
}
