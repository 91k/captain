import { useState, type FormEvent } from 'react';
import { Banner, Button, Input, LayerCard, Switch } from '@cloudflare/kumo';
import { api, useAction, useApi, type ProxyInfo } from '../api';
import { Page, Waiting } from '../Page';
import { seconds } from '../words';

export function Proxy() {
  const { data, error } = useApi<ProxyInfo>('/proxy');
  return (
    <Page title="Proxy" about="Every task goes out through this proxy, unless the task brings its own. If the captcha does not load, Captain tries the next two ports, which many residential proxies map to other addresses.">
      {data ? <ProxyForm initial={data} /> : <Waiting error={error} />}
    </Page>
  );
}

function ProxyForm({ initial }: { initial: ProxyInfo }) {
  const [saved, setSaved] = useState(initial);
  const [form, setForm] = useState({ enabled: initial.enabled, server: initial.server, username: initial.username });
  // Undefined keeps the stored password.
  const [password, setPassword] = useState<string>();
  const [result, setResult] = useState<{ ok: boolean; ms: number; message: string } | null>(null);
  const save = useAction();
  const test = useAction();
  const input = { ...form, password };
  const change = (part: Partial<typeof form>) => { setForm({ ...form, ...part }); setResult(null); };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save.run(async () => {
      const next = await api<ProxyInfo>('/proxy', 'PUT', input);
      setSaved(next);
      setForm({ enabled: next.enabled, server: next.server, username: next.username });
      setPassword(undefined);
    }, 'Proxy saved');
  };

  return (
    <form onSubmit={submit} className="grid gap-6">
      <LayerCard className="grid gap-6 bg-kumo-base px-5 py-5">
        <Switch label="Send tasks through the proxy" checked={form.enabled} onCheckedChange={(enabled) => change({ enabled })} />
        <Input label="Server" placeholder="proxy.example.com:10001" description="Host and port of an HTTP proxy." spellCheck={false} required={form.enabled} value={form.server} onChange={(e) => change({ server: e.target.value })} />
        <div className="grid gap-6 sm:grid-cols-2">
          <Input label="Username" autoComplete="off" spellCheck={false} value={form.username} onChange={(e) => change({ username: e.target.value })} />
          <Input type="password"
            label="Password"
            autoComplete="new-password"
            placeholder={saved.hasPassword ? 'Saved. Type to replace it' : ''}
            value={password ?? ''}
            onChange={(e) => { setPassword(e.target.value || undefined); setResult(null); }}
          />
        </div>
      </LayerCard>
      {result && <Banner variant={result.ok ? 'default' : 'error'} title={result.message} description={result.ok ? `It answered in ${seconds(result.ms)}.` : 'Check the server, the username and the password.'} />}
      <div className="flex gap-3">
        <Button type="submit" variant="primary" loading={save.busy}>Save proxy</Button>
        <Button disabled={!form.server} loading={test.busy} onClick={() => test.run(async () => setResult(await api('/proxy/test', 'POST', input)))}>Test proxy</Button>
      </div>
    </form>
  );
}
