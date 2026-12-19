// Local proxy, shared by every layer.
//
// Serves a captain-owned page under a target hostname over https (the reCAPTCHA
// anchor URL carries a base64 "co" origin, so the page must be served from
// the target host over https for the widget to behave), and tunnels every
// other request to the real internet.
//
// Limits:
//   - the TLS certificate is self-signed for the target host only; the browser
//     must be launched with certificate errors ignored.
//   - only the target host is answered locally; nothing else is inspected.
//   - headers, bodies and query strings are never logged.

import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ProxyRequestInfo {
  // 'page'   -> answered locally with the widget page
  // 'tls'    -> CONNECT for the target host, terminated locally
  // 'tunnel' -> CONNECT for any other host
  // 'http'   -> plain http request, forwarded
  kind: 'page' | 'tls' | 'tunnel' | 'http';
  method: string;
  host: string;
}

export interface WidgetProxyOptions {
  targetHost: string;
  page: string;
  port?: number; // 0 (default) = ephemeral
  certDir?: string; // where a generated cert/key pair is written
  certPath?: string; // explicit cert, wins over certDir
  keyPath?: string; // explicit key, wins over certDir
  upstreamProxy?: string; // http proxy url for everything that is not the target host
  onRequest?: (info: ProxyRequestInfo) => void;
}

export interface WidgetProxy {
  port: number;
  close(): Promise<void>;
}

interface TlsMaterial {
  cert: Buffer;
  key: Buffer;
}

// The openssl config is written to a temp dir, never next to the cert, so the
// cert directory only ever holds the certificate and the key.
function opensslConfig(host: string): string {
  return [
    '[req]',
    'distinguished_name = dn',
    'x509_extensions = v3',
    'prompt = no',
    '[dn]',
    'CN = ' + host,
    '[v3]',
    'subjectAltName = DNS:' + host,
    'basicConstraints = CA:FALSE',
    'keyUsage = digitalSignature, keyEncipherment',
    'extendedKeyUsage = serverAuth',
    ''
  ].join('\n');
}

// A lowercase DNS hostname with at least one dot: labels of [a-z0-9-], 1-63
// characters, no leading or trailing hyphen, 253 characters in all. Anything
// else never reaches the openssl config.
export function isHostname(host: string): boolean {
  if (host.length > 253) return false;
  const labels = host.split('.');
  return labels.length >= 2 && labels.every((l) => /^(?!-)[a-z0-9-]{1,63}(?<!-)$/.test(l));
}

function hostSlug(host: string): string {
  return host.replace(/[^A-Za-z0-9._-]/g, '_');
}

function generateSelfSigned(host: string, certDir: string): { certPath: string; keyPath: string } {
  mkdirSync(certDir, { recursive: true });
  const certPath = path.join(certDir, hostSlug(host) + '.cert.pem');
  const keyPath = path.join(certDir, hostSlug(host) + '.key.pem');

  // A pair already kept for this host is reused when both files are readable.
  try {
    accessSync(certPath, constants.R_OK);
    accessSync(keyPath, constants.R_OK);
    return { certPath, keyPath };
  } catch {
    // missing or unreadable: regenerate
  }

  const work = mkdtempSync(path.join(os.tmpdir(), 'captain-tls-'));
  const configPath = path.join(work, 'openssl.cnf');
  try {
    writeFileSync(configPath, opensslConfig(host), { mode: 0o600 });
    try {
      execFileSync(
        'openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          keyPath,
          '-out',
          certPath,
          '-days',
          '365',
          '-config',
          configPath
        ],
        { stdio: 'ignore' }
      );
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'ENOENT') {
        throw new Error(
          'openssl is not available, so no TLS certificate could be generated for ' +
            host +
            '; supply one with CAPTAIN_TLS_CERT / CAPTAIN_TLS_KEY (or --cert-path/--key-path)'
        );
      }
      throw err;
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return { certPath, keyPath };
}

function loadTls(options: WidgetProxyOptions): TlsMaterial {
  const envCert = process.env.CAPTAIN_TLS_CERT;
  const envKey = process.env.CAPTAIN_TLS_KEY;
  const certPath = options.certPath ?? envCert;
  const keyPath = options.keyPath ?? envKey;

  if (certPath && keyPath) {
    return { cert: readFileSync(certPath), key: readFileSync(keyPath) };
  }
  if (certPath || keyPath) {
    throw new Error('both a certificate and a key are required (CAPTAIN_TLS_CERT / CAPTAIN_TLS_KEY)');
  }

  const certDir = options.certDir ?? path.join(process.cwd(), 'out', 'certs');
  const generated = generateSelfSigned(options.targetHost, certDir);
  return { cert: readFileSync(generated.certPath), key: readFileSync(generated.keyPath) };
}

// The credentials of an upstream proxy URL as a Proxy-Authorization value, or
// null when the URL carries none. An authenticated proxy answers 407 to a
// CONNECT without this header, which looks exactly like a widget that never
// loads.
//
// The header is never logged: this module logs no headers at all.
export function upstreamAuthHeader(upstreamProxy: string): string | null {
  let url: URL;
  try {
    url = new URL(upstreamProxy);
  } catch {
    return null;
  }
  if (!url.username && !url.password) return null;
  const user = decodeURIComponent(url.username);
  const pass = decodeURIComponent(url.password);
  return 'Basic ' + Buffer.from(user + ':' + pass, 'utf8').toString('base64');
}

// Splits "host:port" as it arrives on a CONNECT line.
function splitHostPort(raw: string, fallbackPort: number): { host: string; port: number } {
  const index = raw.lastIndexOf(':');
  if (index === -1) return { host: raw, port: fallbackPort };
  const host = raw.slice(0, index);
  const port = Number(raw.slice(index + 1));
  return { host, port: Number.isFinite(port) && port > 0 ? port : fallbackPort };
}

function upstreamTarget(upstreamProxy: string): { host: string; port: number } {
  const url = new URL(upstreamProxy);
  return { host: url.hostname, port: url.port ? Number(url.port) : 80 };
}

// The bound on a single server close.
const CLOSE_TIMEOUT_MS = 3000;

function destroySockets(sockets: Set<net.Socket>): void {
  for (const socket of sockets) {
    try {
      socket.destroy();
    } catch {
      // the socket is already gone
    }
  }
  sockets.clear();
}

// closeAllConnections exists on Node >= 18.2; the check keeps older runtimes
// working.
function closeAllConnections(server: http.Server | https.Server): void {
  const withMethod = server as unknown as { closeAllConnections?: () => void };
  if (typeof withMethod.closeAllConnections === 'function') {
    withMethod.closeAllConnections();
  }
}

// A server close that never waits longer than timeoutMs.
function closeServer(server: http.Server | https.Server, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(finish, timeoutMs);
    try {
      server.close(() => finish());
    } catch {
      finish();
    }
  });
}

// Starts the local proxy. The returned handle exposes the listening port and a
// close() that tears down both listeners and every open socket.
export async function startWidgetProxy(options: WidgetProxyOptions): Promise<WidgetProxy> {
  const targetHost = options.targetHost;
  if (!isHostname(targetHost)) throw new Error('targetHost is not a valid hostname');
  const page = options.page;
  const tls = loadTls(options);

  const sockets = new Set<net.Socket>();

  // Every socket that can hold the process alive is tracked here, so close()
  // can destroy all of them.
  const track = (socket: net.Socket): void => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {
      // The socket stays in the set until it closes, so close() can destroy it.
      try {
        socket.destroy();
      } catch {
        // already gone
      }
    });
  };

  const servePage = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(page);
  };

  const httpsServer = https.createServer(
    { key: tls.key, cert: tls.cert, ALPNProtocols: ['http/1.1'] },
    (req, res) => {
      const host = (req.headers.host ?? '').split(':')[0];
      if (host !== targetHost) {
        res.writeHead(502, { 'content-type': 'text/plain' });
        res.end('not the target host');
        return;
      }
      servePage(req, res);
    }
  );

  const proxy = http.createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0];
    if (host === targetHost) {
      options.onRequest?.({ kind: 'page', method: req.method ?? 'GET', host });
      servePage(req, res);
      return;
    }
    options.onRequest?.({ kind: 'http', method: req.method ?? 'GET', host });

    // The incoming socket of a forwarded request keeps the server open too.
    track(req.socket);

    const headers = { ...req.headers };
    delete headers['proxy-connection'];

    if (options.upstreamProxy) {
      // Absolute-form request line: the upstream proxy resolves the target.
      const target = upstreamTarget(options.upstreamProxy);
      const absolute = 'http://' + (req.headers.host ?? host) + (req.url ?? '/');
      const auth = upstreamAuthHeader(options.upstreamProxy);
      if (auth) headers['proxy-authorization'] = auth;
      const upstream = http.request(
        {
          host: target.host,
          port: target.port,
          method: req.method,
          path: absolute,
          headers,
          // No keep-alive pooling: the default agent keeps idle sockets
          // alive, which keeps the process alive after close().
          agent: false
        },
        (up) => {
          res.writeHead(up.statusCode ?? 502, up.headers);
          up.pipe(res);
        }
      );
      upstream.on('socket', (socket) => track(socket));
      upstream.on('error', () => {
        res.writeHead(502);
        res.end('upstream error');
      });
      req.pipe(upstream);
      return;
    }

    const forwardPort = Number((req.headers.host ?? '').split(':')[1]);
    const forwarded = http.request(
      {
        host,
        port: Number.isFinite(forwardPort) && forwardPort > 0 ? forwardPort : 80,
        method: req.method,
        path: req.url ?? '/',
        headers,
        agent: false
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      }
    );
    forwarded.on('socket', (socket) => track(socket));
    forwarded.on('error', () => {
      res.writeHead(502);
      res.end('upstream error');
    });
    req.pipe(forwarded);
  });

  // Sockets that reach the tls server from any source are tracked too.
  httpsServer.on('connection', (socket: net.Socket) => track(socket));

  proxy.on('connect', (req, clientSocket: net.Socket, head: Buffer) => {
    const { host, port } = splitHostPort(req.url ?? '', 443);
    track(clientSocket);
    clientSocket.on('error', () => clientSocket.destroy());

    if (host === targetHost) {
      // Answer the CONNECT, then let the https server run the TLS handshake so
      // the page is served from the target origin.
      options.onRequest?.({ kind: 'tls', method: 'CONNECT', host });
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) clientSocket.unshift(head);
      httpsServer.emit('connection', clientSocket);
      return;
    }

    options.onRequest?.({ kind: 'tunnel', method: 'CONNECT', host });

    const connectThroughProxy = (): void => {
      const target = upstreamTarget(options.upstreamProxy as string);
      const auth = upstreamAuthHeader(options.upstreamProxy as string);
      const upstream = net.connect(target.port, target.host, () => {
        upstream.write(
          'CONNECT ' + host + ':' + port + ' HTTP/1.1\r\n' +
            'Host: ' + host + ':' + port + '\r\n' +
            (auth ? 'Proxy-Authorization: ' + auth + '\r\n' : '') +
            '\r\n'
        );
      });
      track(upstream);
      upstream.on('error', () => {
        clientSocket.destroy();
        upstream.destroy();
      });
      clientSocket.on('error', () => upstream.destroy());

      const chunks: Buffer[] = [];
      const onHandshake = (chunk: Buffer): void => {
        chunks.push(chunk);
        const buffered = Buffer.concat(chunks);
        const end = buffered.indexOf('\r\n\r\n');
        if (end === -1) return;
        upstream.off('data', onHandshake);
        if (!/^HTTP\/1\.[01] 200/.test(buffered.toString('latin1', 0, end))) {
          clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
          upstream.destroy();
          return;
        }
        // Whatever came after the proxy response header is tunnel payload.
        const leftover = buffered.subarray(end + 4);
        if (leftover.length) upstream.unshift(leftover);
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head && head.length) upstream.write(head);
        upstream.pipe(clientSocket);
        clientSocket.pipe(upstream);
      };
      upstream.on('data', onHandshake);
    };

    if (options.upstreamProxy) {
      connectThroughProxy();
      return;
    }

    const upstream = net.connect(port, host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    track(upstream);
    upstream.on('error', () => {
      clientSocket.destroy();
      upstream.destroy();
    });
    clientSocket.on('error', () => upstream.destroy());
  });

  await new Promise<void>((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(options.port ?? 0, '127.0.0.1', () => {
      proxy.off('error', reject);
      resolve();
    });
  });

  const address = proxy.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;

  let closed = false;

  return {
    port,
    // Idempotent and never rejects: the close is bounded, and a teardown
    // that fails is reported by the caller, not by an exception.
    close: async (): Promise<void> => {
      if (closed) return;
      closed = true;
      try {
        destroySockets(sockets);
        closeAllConnections(proxy);
        closeAllConnections(httpsServer);
        await Promise.all([
          closeServer(proxy, CLOSE_TIMEOUT_MS),
          closeServer(httpsServer, CLOSE_TIMEOUT_MS)
        ]);
        destroySockets(sockets);
      } catch {
        // close never rejects
      }
    }
  };
}

// The proxies a widget load tries in order: the one given, then the same URL
// on each following port. Residential gateways that pin one exit IP per port
// (us.decodo.com:10001, :10002, ...) hand out a different IP on the next port,
// so a dead exit costs one short timeout instead of the whole run.
// ponytail: assumes port-per-session gateways; a proxy whose next port is not
// another session just fails the retry fast. Take a proxy list in the input if
// that ever matters.
export function proxyAttempts(proxy: string | undefined, retries: number): (string | undefined)[] {
  if (!proxy) return [undefined];
  let url: URL;
  try {
    url = new URL(proxy);
  } catch {
    return [proxy];
  }
  const port = Number(url.port);
  if (!url.port || !Number.isInteger(port)) return [proxy];
  const out: string[] = [proxy];
  for (let i = 1; i <= Math.max(0, retries) && port + i <= 65535; i++) {
    url.port = String(port + i);
    out.push(url.toString());
  }
  return out;
}
