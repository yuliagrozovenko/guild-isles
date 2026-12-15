import { application } from './http.js'
application(process.env).listen(Number(process.env.PORT || 3102), '127.0.0.1')
