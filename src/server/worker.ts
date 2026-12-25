import { servePaidReading } from './paidReading'
import { serveFreeReading } from './freeReading'

export default {
  fetch(request: Request, env: Parameters<typeof servePaidReading>[1] & Parameters<typeof serveFreeReading>[1]
    & { ASSETS: { fetch(request: Request): Promise<Response> } }) {
    const path = new URL(request.url).pathname
    if (path === '/api/reading') return serveFreeReading(request, env)
    return path.startsWith('/api/paid-reading/') ? servePaidReading(request, env) : env.ASSETS.fetch(request)
  },
}
