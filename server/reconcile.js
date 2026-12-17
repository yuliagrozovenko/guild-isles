import { statSync } from 'node:fs'
import { createService } from './service.js'
import { site } from './web.js'

// Только учёт уже состоявшегося полного возврата или подтверждённой отмены. Не подключать к HTTP.
let service
try {
  const env = process.env
  if (env.STOP_NEW_SALES !== '1' || !env.VK_DATABASE || !statSync(env.VK_DATABASE).isFile()) throw Error()
  let line = ''
  process.stdin.setEncoding('utf8')
  for await (const part of process.stdin) {
    line += part
    if (line.length > 2048) throw Error()
  }
  const record = JSON.parse(line)
  service = createService(env, { web: site(env) })
  const result =
    record.confirmed === 'unpaid-cancellation-verified'
      ? service.recordCancellation(record)
      : service.recordRefund(record)
  console.log(JSON.stringify(result))
} catch {
  console.error('Запись не подтверждена. Сверьте операцию, сумму, среду и режим остановки продаж.')
  process.exitCode = 1
} finally {
  service?.close()
}
