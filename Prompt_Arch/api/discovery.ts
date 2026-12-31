import { handleDiscovery } from '../server/discovery.ts'

export default {
  fetch(request: Request) {
    return handleDiscovery(request)
  },
}
