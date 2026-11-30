import { servePaidReading } from './paidReading'

export default {
  fetch(request: Request, env: Parameters<typeof servePaidReading>[1] & { ASSETS: { fetch(request: Request): Promise<Response> } }) {
    const path = new URL(request.url).pathname
    return path.startsWith('/api/paid-reading/') ? servePaidReading(request, env) : env.ASSETS.fetch(request)
  },
}
