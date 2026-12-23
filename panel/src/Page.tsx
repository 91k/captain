import type { ReactNode } from 'react';
import { Banner, Loader } from '@cloudflare/kumo';
import { challenge } from './words';

/** The frame of every page but the overview. */
export function Page({ title, about, wide, action, children }: { title: string; about: string; wide?: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <div className={`grid gap-8 px-5 py-8 md:px-10 md:py-10 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1.5">
          <h1 className="text-3xl font-semibold">{title}</h1>
          <p className="max-w-[65ch] text-kumo-subtle">{about}</p>
        </div>
        {action}
      </header>
      {children}
    </div>
  );
}

/** What to show instead of data that is not there. */
export function Waiting({ error }: { error?: string }) {
  return error ? <Banner variant="error" title={error} /> : <div className="grid h-40 place-content-center"><Loader /></div>;
}

export function ChallengeName({ id }: { id: string }) {
  const { name, logo } = challenge(id);
  return (
    <span className="flex items-center gap-2.5 whitespace-nowrap">
      {logo && <img src={logo} alt="" className="size-5 object-contain" />}
      {name}
    </span>
  );
}
