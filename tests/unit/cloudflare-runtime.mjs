// Node has no cloudflare:workers module. Replace only the platform base class.
// The production request handler, RPC and transaction callbacks are unchanged.
import * as modules from 'node:module';

const asModule = source => 'data:text/javascript,' + encodeURIComponent(source);
const runtime = asModule('export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }');
if (modules.registerHooks) {
    modules.registerHooks({
        resolve(name, context, next) {
            if (name === 'cloudflare:workers') return { shortCircuit: true, url: runtime };
            return next(name, context);
        }
    });
} else {
    // Node 22 before 22.15 only supports the asynchronous hooks API.
    modules.register(asModule(`
        export function resolve(name, context, next) {
            if (name === 'cloudflare:workers') return { shortCircuit: true, url: ${JSON.stringify(runtime)} };
            return next(name, context);
        }
    `));
}
