/* save.pincodeit.com Worker entry. Only the default handler is exported: workerd treats every named export of
 * the entry module as an entrypoint. The logic and its tests live in ./proxy.js. */
import { route } from './proxy.js';

export default {
  fetch(request, env, ctx) {
    return route(request, env, ctx, { cache: typeof caches !== 'undefined' && caches.default ? caches.default : null });
  }
};
