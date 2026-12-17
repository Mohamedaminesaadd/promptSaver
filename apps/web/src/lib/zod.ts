import { z } from "zod";

/*
 * The production Content-Security-Policy forbids eval (`script-src 'self'`). Without
 * `jitless`, zod probes `new Function` when an object schema is created; the browser
 * reports that as a CSP violation even though zod catches the error. This module runs
 * before any schema is defined, so the probe never happens.
 */
z.config({ jitless: true });

export { z };
