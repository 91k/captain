import { spawnSync } from 'node:child_process';

function compose(args, capture = false) {
  const result = spawnSync('docker', ['compose', ...args], {
    cwd: new URL('../', import.meta.url),
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
    encoding: 'utf8'
  });
  if (result.error?.code === 'ENOENT') throw new Error('Install Docker with Docker Compose first.');
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  return result.stdout;
}

try {
  // Validate Compose's resolved settings without printing credentials.
  const { services } = JSON.parse(compose(['config', '--format', 'json'], true));
  const env = services.solver.environment;
  const host = new URL(env.CAPTAIN_MODEL_URL).hostname;
  const required = ['CAPTAIN_API_TOKEN'];
  if (host === 'api.liquid.ai') required.push('LIQUID_API_KEY');
  if (/(^|\.)openrouter\.ai$/.test(host)) required.push('OPENROUTER_API_KEY');
  const missing = required.filter(name => !env[name]?.trim());
  if (missing.length) throw new Error('Set ' + missing.join(', ') + ' in your environment or the project .env file.');

  compose(['up', '--build', '--wait', '--wait-timeout', '90', 'solver']);
  console.log('Captain is ready at http://127.0.0.1:8787');
} catch (error) {
  console.error('Captain installation failed:', error.message);
  process.exitCode = 1;
}
