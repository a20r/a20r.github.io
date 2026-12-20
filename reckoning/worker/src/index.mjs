// Cloudflare Worker entry. Owner: Engineer D.
import { handle } from './handler.mjs';

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
