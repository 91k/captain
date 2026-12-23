import { LayerCard, Link, Switch } from '@cloudflare/kumo';
import { api, useAction, useApi, type ServiceInfo } from '../api';
import { Page, Waiting } from '../Page';
import { challenge } from '../words';

export function Challenges() {
  const { data, error, reload } = useApi<ServiceInfo[]>('/services');
  const { run, busy } = useAction();
  return (
    <Page title="Challenges" about="Turn off what you do not need. New tasks of that type are refused, and tasks that are already running finish.">
      {!data ? <Waiting error={error} /> : (
        <LayerCard className="divide-y divide-kumo-hairline bg-kumo-base">
          {data.map(({ id, enabled, model }) => {
            const { name, logo, about, docs } = challenge(id);
            return (
              <div key={id} className="flex items-center gap-5 px-5 py-4">
                {logo && <img src={logo} alt="" className={`size-9 shrink-0 object-contain ${enabled ? '' : 'opacity-40 grayscale'}`} />}
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <h2 className="text-lg font-semibold">{name}</h2>
                  <p className="text-kumo-subtle">
                    {about} {model ? 'Uses the decision model.' : 'Needs no model.'} {docs && <Link href={docs} target="_blank" rel="noreferrer">Fields and limits</Link>}
                  </p>
                </div>
                <Switch
                  aria-label={name}
                  checked={enabled}
                  disabled={busy}
                  onCheckedChange={(next) => run(async () => { await api('/services/' + id, 'PUT', { enabled: next }); reload(); }, `${name} turned ${next ? 'on' : 'off'}`)}
                />
              </div>
            );
          })}
        </LayerCard>
      )}
    </Page>
  );
}
