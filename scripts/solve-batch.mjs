// Solves N reCAPTCHA v2 challenges at once through the captain HTTP API and
// reports which tokens the target's own check accepted.
//
//   CAPTAIN_PROXIES="host:port:user:pass,host:port:user:pass,..." \
//     node scripts/solve-batch.mjs [count]
//
// One task per proxy line (round-robin when count > lines). Each task carries
// verifyEndpoint, so the API replays the token into the target's check:
// status success = verified, fail/verify_rejected = rejected by the target.
// The API must run with CAPTAIN_BROWSER_CONCURRENCY >= count to solve in parallel.
//
// Env: CAPTAIN_API (default http://127.0.0.1:8787), CAPTAIN_API_TOKEN (when the API
// needs one), CAPTAIN_TARGET_SITEKEY / CAPTAIN_TARGET_DOMAIN / CAPTAIN_TARGET_VERIFY
// (default: the capmonster.cloud v2 demo).
// Prints no token and no proxy credential.

const api = process.env.CAPTAIN_API ?? 'http://127.0.0.1:8787';
const siteKey = process.env.CAPTAIN_TARGET_SITEKEY ?? '6LfAuT8rAAAAACJ5tdL0Tnl2rou_3Ypio5xKHXx0';
const domain = process.env.CAPTAIN_TARGET_DOMAIN ?? 'capmonster.cloud';
const verifyEndpoint = process.env.CAPTAIN_TARGET_VERIFY ?? 'https://capmonster.cloud/api/verify-recaptcha';
const count = Number(process.argv[2] ?? 10);
const headers = { 'content-type': 'application/json' };
if (process.env.CAPTAIN_API_TOKEN) headers.authorization = 'Bearer ' + process.env.CAPTAIN_API_TOKEN;

// host:port:user:pass -> http://user:pass@host:port
export function proxyUrl(line) {
  const [host, port, user, ...rest] = line.trim().split(':');
  const pass = rest.join(':');
  if (!host || !port) throw new Error('a proxy line needs host:port[:user:pass]');
  const auth = user ? encodeURIComponent(user) + ':' + encodeURIComponent(pass) + '@' : '';
  return `http://${auth}${host}:${port}`;
}

async function call(method, url, body) {
  const res = await fetch(api + url, { method, headers, body: body && JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (res.status >= 400) throw new Error(`${method} ${url}: ${res.status} ${json.code ?? ''} ${json.message ?? ''}`);
  return json;
}

async function solveOne(i, proxy) {
  const started = Date.now();
  let view = await call('POST', '/v1/tasks', { type: 'recaptcha-v2', siteKey, domain, proxy, verifyEndpoint });
  while (view.status === 'pending') {
    await new Promise((r) => setTimeout(r, view.pollAfterMs ?? 2000));
    view = await call('GET', '/v1/tasks/' + view.id);
  }
  const record = await call('GET', '/v1/runs/' + view.id).catch(() => ({}));
  const v = record.detail?.verification;
  return {
    i,
    id: view.id,
    status: view.status,
    reason: view.reason ?? '',
    rounds: record.detail?.rounds?.length ?? '?',
    verify: v ? `${v.httpStatus ?? '-'} ${v.responseBody ?? v.error ?? ''}`.trim() : '-',
    cost: view.estimatedCost,
    seconds: ((Date.now() - started) / 1000).toFixed(1)
  };
}

async function main() {
  const lines = (process.env.CAPTAIN_PROXIES ?? '').split(/[\n,]/).map((l) => l.trim()).filter(Boolean);
  const proxies = lines.map(proxyUrl);
  const jobs = Array.from({ length: count }, (_, i) =>
    solveOne(i + 1, proxies.length ? proxies[i % proxies.length] : undefined).catch((err) => ({
      i: i + 1,
      status: 'client_error',
      reason: String(err.message ?? err).slice(0, 160)
    }))
  );
  const results = await Promise.all(jobs);
  console.table(results);
  const ok = results.filter((r) => r.status === 'success').length;
  const cost = results.reduce((sum, r) => sum + (r.cost ?? 0), 0);
  console.log(`verified ${ok}/${count}, model cost $${cost.toExponential(2)}`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  // self-check of the proxy line parser, then the run
  console.assert(
    proxyUrl('gate.example.com:10001:u1:a+b/c') === 'http://u1:a%2Bb%2Fc@gate.example.com:10001',
    'proxyUrl'
  );
  console.assert(proxyUrl('h:1') === 'http://h:1', 'proxyUrl without auth');
  await main();
}
