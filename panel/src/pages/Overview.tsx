import { lazy, Suspense, useState } from 'react';
import { Banner, Button, Empty, LayerCard, Loader, Tabs } from '@cloudflare/kumo';
import { useApi, type Overview as Data, type Status } from '../api';
import { ChallengeName, Waiting } from '../Page';
import { useDark } from '../theme';
import { count, OUTCOME, reasonText, seconds, usd } from '../words';

const AsciiSea = lazy(() => import('../scene/AsciiSea'));
const OutcomeChart = lazy(() => import('./OutcomeChart'));

const RANGES = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' }
];
const STATUSES: Status[] = ['success', 'fail', 'error'];
const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

function Headline({ data, range }: { data: Data; range: string }) {
  const period = 'the last ' + RANGES.find(({ value }) => value === range)!.label;
  if (data.total === 0) return <>No captchas in {period}</>;
  return <>Captain solved {count(data.success)} of {count(data.total)} captchas in {period}</>;
}

export function Overview() {
  const [range, setRange] = useState('24h');
  const { data, error } = useApi<Data>('/overview?range=' + range, 3000);
  const dark = useDark();
  const running = data?.active.length ?? 0;

  return (
    <>
      <section className="relative h-[29rem] md:h-[25rem] overflow-hidden bg-(--ice-sky)">
        {data && (
          <div className="absolute inset-x-0 top-36 bottom-0 md:top-0">
            <Suspense>
              <AsciiSea runs={data.recent} busy={running > 0} dark={dark} />
            </Suspense>
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-5 md:bg-linear-to-r md:from-(--ice-sky) md:via-(--ice-sky)/80 md:via-30% md:to-transparent md:to-60% md:p-10">
          {data && (
            <h1 className="max-w-[17ch] text-4xl/[1.08] font-semibold md:text-5xl/[1.05]">
              <Headline data={data} range={range} />
            </h1>
          )}
          <div className="grid max-w-xs gap-3">
            {data && data.recent.length > 0 && (
              <p className="hidden text-kumo-strong md:block">Each colored mark is one of your last {count(data.recent.length)} runs. Point at one to see it.</p>
            )}
            <Tabs className="pointer-events-auto w-fit" tabs={RANGES} value={range} onValueChange={setRange} />
          </div>
        </div>
      </section>

      {!data ? <Waiting error={error} /> : (
        <div className="grid gap-10 px-5 py-8 md:px-10">
          {error && <Banner variant="error" title={error} />}
          {running > 0 && <Running active={data.active} />}
          {data.recent.length === 0 ? (
            <Empty
              title="No runs yet"
              description="Send your first task, and its result shows up here and on the water."
              contents={<Button onClick={() => open('https://captain.udp.re/start/quickstart/', '_blank', 'noopener')}>Open the quick start</Button>}
            />
          ) : (
            <>
              <div className="grid items-start gap-10 xl:grid-cols-[1.7fr_1fr]">
                <section className="grid gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                    <h2 className="text-xl font-semibold">Runs over time</h2>
                    <ul className="flex flex-wrap gap-x-5 gap-y-1">
                      {STATUSES.map((status) => (
                        <li key={status} className="flex items-center gap-2">
                          <span className="size-2.5 rounded-xs" style={{ background: OUTCOME[status].color }} />
                          {OUTCOME[status].label}
                          <span className="nums text-kumo-subtle">{count(data[status])}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <LayerCard className="bg-kumo-base px-5 py-4">
                    <Suspense fallback={<div className="grid h-[260px] place-content-center"><Loader /></div>}>
                      <OutcomeChart buckets={data.buckets} range={range} dark={dark} />
                    </Suspense>
                  </LayerCard>
                </section>
                <ByChallenge services={data.services} />
              </div>
              <div className="grid items-start gap-10 xl:grid-cols-[1.7fr_1fr]">
                <Reasons reasons={data.reasons} />
                <Facts data={data} />
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

function Running({ active }: { active: Data['active'] }) {
  return (
    <section className="grid gap-3" aria-live="polite">
      <h2 className="text-xl font-semibold">Running now</h2>
      <ul className="grid gap-2">
        {active.slice(0, 6).map((task) => (
          <li key={task.id} className="flex items-center gap-3">
            <Loader size={16} />
            <ChallengeName id={task.service} />
            <span className="nums text-kumo-subtle">
              {task.phase === 'queued' ? 'Waiting in the queue' : task.phase === 'verifying' ? 'Checking the token' : task.round ? `Round ${task.round} of ${task.maxRounds}` : 'Solving'}
            </span>
          </li>
        ))}
        {active.length > 6 && <li className="text-kumo-subtle">and {active.length - 6} more</li>}
      </ul>
    </section>
  );
}

function ByChallenge({ services }: { services: Data['services'] }) {
  return (
    <section className="grid gap-4">
      <h2 className="text-xl font-semibold">By challenge</h2>
      <ul className="grid gap-5">
        {services.map((service) => (
          <li key={service.id} className="grid gap-2">
            <div className="flex items-baseline justify-between gap-4">
              <ChallengeName id={service.id} />
              <span className="nums text-kumo-subtle">
                {service.total ? <><span className="font-medium text-kumo-default">{share(service.success, service.total)}%</span> of {count(service.total)}</> : 'No runs'}
              </span>
            </div>
            <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-kumo-recessed">
              {STATUSES.map((status) => service[status] > 0 && (
                <span key={status} title={`${OUTCOME[status].label}: ${service[status]}`} style={{ flexGrow: service[status], background: OUTCOME[status].color }} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Reasons({ reasons }: { reasons: Data['reasons'] }) {
  const sorted = Object.entries(reasons).sort(([, a], [, b]) => b - a).slice(0, 6);
  return (
    <section className="grid gap-4">
      <h2 className="text-xl font-semibold">Why runs did not solve</h2>
      {sorted.length === 0 ? <p className="text-kumo-subtle">Every run in this period was solved.</p> : (
        <ul className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-3">
          {sorted.map(([reason, times]) => (
            <li key={reason} className="contents">
              <span>{reasonText(reason)}</span>
              <span className="h-2 rounded-r-sm bg-kumo-strong" style={{ width: `${(times / sorted[0][1]) * 100}%`, background: 'var(--text-color-kumo-subtle)' }} />
              <span className="nums text-right">{count(times)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Facts({ data }: { data: Data }) {
  const facts = [
    ['Median solve time', seconds(data.medianMs)],
    ['Model cost', usd(data.cost)],
    ['Cost per 1,000 solved', data.success ? usd((data.cost / data.success) * 1000) : 'None yet'],
    ['Model', data.model]
  ];
  return (
    <section className="grid gap-4">
      <h2 className="text-xl font-semibold">Speed and cost</h2>
      <dl className="grid gap-2.5">
        {facts.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-6">
            <dt className="text-kumo-subtle">{name}</dt>
            <dd className="nums text-right font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
