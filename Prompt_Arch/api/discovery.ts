import { handleDiscovery } from '../server/discovery.ts'
import shell from '../server/generated-shell.mjs'

export default {
  fetch(request: Request) {
    return handleDiscovery(request, { readShell: async () => shell })
  },
}
