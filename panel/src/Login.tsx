import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Button, Input, Text } from '@cloudflare/kumo';
import { api, type Account } from './api';
import logo from './assets/logo.png';
import { useDark } from './theme';

const AsciiSea = lazy(() => import('./scene/AsciiSea'));

export function Login({ onSignedIn }: { onSignedIn: (account: Account) => void }) {
  const dark = useDark();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      onSignedIn(await api<Account>('/login', 'POST', { username: username.trim(), password }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh grid-rows-[15rem_1fr] lg:grid-cols-[1fr_27rem] lg:grid-rows-1">
      <div className="relative bg-(--ice-sky)">
        <Suspense>
          <AsciiSea runs={[]} dark={dark} />
        </Suspense>
      </div>
      <div className="flex flex-col justify-center bg-kumo-base px-8 py-10 lg:px-12">
        <form onSubmit={submit} className="mx-auto grid w-full max-w-sm gap-7">
          <div className="grid gap-1.5">
            <h1 className="mb-3 flex items-center gap-3 text-3xl font-semibold">
              <img src={logo} alt="" className="size-12" />
              <span>Captain</span>
            </h1>
            <Text variant="secondary">Sign in with the username and password the installer showed you.</Text>
          </div>
          <div className="grid gap-5">
            <Input label="Username" autoComplete="username" autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} />
            <Input type="password"
              label="Password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={error || undefined}
              variant={error ? 'error' : 'default'}
            />
          </div>
          <Button type="submit" variant="primary" size="lg" loading={busy} className="justify-center">Sign in</Button>
          <Text variant="secondary">
            Lost the password? Run <span className="font-mono text-[0.9em]">captain password</span> on the machine Captain runs on to get a new one.
          </Text>
        </form>
      </div>
    </main>
  );
}
