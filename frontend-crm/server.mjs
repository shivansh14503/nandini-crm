/**
 * Starts the CRM web app (code review S7, CRM-510). Same as `next dev` / `next start`, with one difference: the
 * `X-Forwarded-For` header the API reads to learn the visitor's IP is set here from the real connection, never taken
 * from the browser. Next.js keeps a client-sent `X-Forwarded-For` as it is and forwards it to the API through the
 * `/api` rewrite, so before this anyone could pretend to be another address and slip past the per-IP rate limits
 * (sign-in, forgot password, public forms) or write a false IP into the audit log.
 *
 *   node server.mjs --dev -p 8007    development mode (hot reload), what `npm run dev` runs
 *   node server.mjs -p 8007          production mode, after `npm run build`; what `npm run start` runs
 *
 * Options, as `next dev` / `next start` take them: `-p` / `--port` (default 8007) and `-H` / `--hostname` (default all
 * interfaces). Environment:
 *   TRUSTED_PROXY_HOPS     how many reverse proxies (nginx, a load balancer) sit in front of this server and append
 *                          the visitor's address to X-Forwarded-For. Default 0: browsers connect straight here, so the
 *                          connection's own address is the visitor. Set 1 behind one proxy, and so on.
 */
import { createServer } from 'node:http';

const args = process.argv.slice(2);
const dev = args.includes('--dev');
/** The value after `-x` / `--name` on the command line. */
const option = (...names) => {
    const at = args.findIndex((arg) => names.includes(arg));
    return at === -1 ? undefined : args.at(at + 1);
};
// Next.js reads NODE_ENV while it loads, so it is settled before `next` is imported.
process.env.NODE_ENV ??= dev ? 'development' : 'production';

const { default: next } = await import('next');

const port = Number.parseInt(option('-p', '--port') ?? '', 10) || 8007;
const host = option('-H', '--hostname');
const trustedHops = Math.max(0, Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? '', 10) || 0);

/** The visitor's address: the connection's own, or the entry the trusted proxies added (counting from the right). */
function clientAddress(forwardedFor, remoteAddress, hops = trustedHops) {
    const socketAddress = (remoteAddress ?? '').replace(/^::ffff:/, '');
    if (hops === 0) return socketAddress;
    const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : (forwardedFor ?? '');
    const chain = [
        ...header
            .split(',')
            .map((entry) => entry.trim())
            .filter(Boolean),
        socketAddress,
    ];
    return chain[Math.max(0, chain.length - 1 - hops)];
}

const httpServer = createServer();
const app = next({ dev, hostname: host ?? 'localhost', port, httpServer });
const handle = app.getRequestHandler();
await app.prepare();

httpServer.on('request', (req, res) => {
    req.headers['x-forwarded-for'] = clientAddress(req.headers['x-forwarded-for'], req.socket.remoteAddress);
    handle(req, res);
});
httpServer.listen(port, host, () => {
    console.log(`> Nandini CRM web listening on http://${host ?? 'localhost'}:${port} (${dev ? 'development' : 'production'})`);
});
