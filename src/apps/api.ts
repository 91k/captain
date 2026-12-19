// The HTTP API server: one process, one store, one bound port.
//
//   node dist/apps/api.js
//
// The store and the service registry are wired here; the routes live in
// core/http.ts. A bearer token is required whenever the bind address is not
// a loopback one, and the process refuses to start without it.
//
// Limits:
//   - one process, in-memory store: a restart loses every task
//   - one browser at a time: the store's queue is the only concurrency
//   - the token and the API key stay in the environment; nothing here prints
//     or writes either of them

import path from 'node:path';
import { serve } from '@hono/node-server';
import { config } from '../core/config.js';
import type { Service } from '../core/contract.js';
import { createApp } from '../core/http.js';
import { createTaskStore } from '../core/tasks.js';
import { services } from '../services/index.js';

const LOOPBACK_HOSTS = ['127.0.0.1', '::1', 'localhost'];

/** Where a service's run records are appended. */
function recordPathFor(service: Service): string {
  if (service.id === 'recaptcha-v2') return path.join(config.solveOutDir, 'runs.jsonl');
  return path.join(config.outDir, service.id, 'runs.jsonl');
}

function usage(): string {
  return [
    'usage: node dist/apps/api.js',
    '',
    '  CAPTAIN_API_HOST    bind address (default ' + config.apiHost + ')',
    '  CAPTAIN_API_PORT    bind port (default ' + config.apiPort + ')',
    '  CAPTAIN_API_TOKEN   bearer token, required when the host is not loopback',
    '',
    '  --help           print this and exit'
  ].join('\n');
}

function main(): void {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stdout.write(usage() + '\n');
    process.exit(0);
  }

  const requireAuth = !LOOPBACK_HOSTS.includes(config.apiHost);
  if (requireAuth && !config.apiToken) {
    process.stderr.write(
      'error: CAPTAIN_API_TOKEN is required when the API host is not a loopback address\n'
    );
    process.exit(1);
  }

  const store = createTaskStore({ services, recordPathFor });
  const app = createApp({
    services,
    store,
    token: config.apiToken,
    requireAuth,
    statsFiles: [
      path.join(config.solveOutDir, 'runs.jsonl'),
      path.join(config.outDir, 'slide', 'runs.jsonl')
    ]
  });

  const server = serve(
    { fetch: app.fetch, hostname: config.apiHost, port: config.apiPort },
    (info) => {
      process.stdout.write('captain api listening on http://' + info.address + ':' + info.port + '\n');
    }
  );

  // Stop taking work, give running tasks a bounded moment to write their
  // records, then close the listener.
  const shutdown = (): void => {
    void store.close().then(() => server.close(() => process.exit(0)));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
