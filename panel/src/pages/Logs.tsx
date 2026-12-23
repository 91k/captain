import { useState } from 'react';
import { Badge, Button, Empty, LayerCard, LayerDialog, Select, Table } from '@cloudflare/kumo';
import { useApi, type LogRun, type ServiceInfo, type Status } from '../api';
import { ChallengeName, Page, Waiting } from '../Page';
import { challenge, count, OUTCOME, reasonText, seconds, usd, when } from '../words';

const PER_PAGE = 50;

export function Logs() {
  const [service, setService] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState<LogRun | null>(null);
  const services = useApi<ServiceInfo[]>('/services').data ?? [];
  // Only the newest page moves; a page someone is reading stays put.
  const { data, error } = useApi<{ total: number; runs: LogRun[] }>(
    '/logs?' + new URLSearchParams({ service, status, offset: String(offset) }),
    offset === 0 ? 3000 : undefined
  );
  const filter = (set: (value: string) => void) => (value: string | null) => { set(value ?? ''); setOffset(0); };

  return (
    <Page wide title="Logs" about="Every finished run, newest first. Tokens, keys and proxy logins are never written down.">
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-3">
          <Select label="Challenge" className="w-52" value={service} onValueChange={filter(setService)} items={{ '': 'All challenges', ...Object.fromEntries(services.map(({ id }) => [id, challenge(id).name])) }} />
          <Select label="Result" className="w-40" value={status} onValueChange={filter(setStatus)} items={{ '': 'All results', success: OUTCOME.success.label, fail: OUTCOME.fail.label, error: OUTCOME.error.label }} />
        </div>
        {!data ? <Waiting error={error} /> : data.total === 0 ? (
          <Empty title="No runs here" description={service || status ? 'No run matches these filters.' : 'Finished tasks show up here.'} />
        ) : (
          <>
            <LayerCard className="overflow-x-auto p-0">
              <Table>
                <Table.Header>
                  <Table.Row>
                    <Table.Head>Time</Table.Head>
                    <Table.Head>Challenge</Table.Head>
                    <Table.Head>Result</Table.Head>
                    <Table.Head>Reason</Table.Head>
                    <Table.Head className="text-right">Took</Table.Head>
                    <Table.Head className="text-right">Cost</Table.Head>
                    <Table.Head><span className="sr-only">Details</span></Table.Head>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {data.runs.map((entry, i) => (
                    <Table.Row key={entry.id ?? entry.ts + i}>
                      <Table.Cell className="nums whitespace-nowrap">{when(entry.ts)}</Table.Cell>
                      <Table.Cell><ChallengeName id={entry.service} /></Table.Cell>
                      <Table.Cell><Badge variant={OUTCOME[entry.status as Status].badge} className="whitespace-nowrap">{OUTCOME[entry.status as Status].label}</Badge></Table.Cell>
                      <Table.Cell className="text-kumo-subtle">{reasonText(entry.reason)}</Table.Cell>
                      <Table.Cell className="nums text-right whitespace-nowrap">{seconds(entry.latencyMs)}</Table.Cell>
                      <Table.Cell className="nums text-right">{usd(entry.usage?.cost ?? 0)}</Table.Cell>
                      <Table.Cell className="text-right"><Button size="sm" variant="ghost" onClick={() => { setRun(entry); setOpen(true); }}>Details</Button></Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </LayerCard>
            <div className="flex items-center justify-between gap-4">
              <p className="nums text-kumo-subtle">{count(offset + 1)} to {count(offset + data.runs.length)} of {count(data.total)}</p>
              <div className="flex gap-2">
                <Button size="sm" disabled={offset === 0} onClick={() => setOffset(offset - PER_PAGE)}>Newer</Button>
                <Button size="sm" disabled={offset + PER_PAGE >= data.total} onClick={() => setOffset(offset + PER_PAGE)}>Older</Button>
              </div>
            </div>
          </>
        )}
      </div>

      <LayerDialog.Root open={open} onOpenChange={setOpen}>
        <LayerDialog.Content size="lg">
          <LayerDialog.Title>{run ? challenge(run.service).name : ''}</LayerDialog.Title>
          <LayerDialog.Description>{run ? `${OUTCOME[run.status].label}, ${when(run.ts)}` : ''}</LayerDialog.Description>
          <LayerDialog.Body>
            <pre className="max-h-[55vh] overflow-auto rounded-lg bg-kumo-recessed px-4 py-3 font-mono text-[13px]/5 whitespace-pre-wrap [overflow-wrap:anywhere]">{JSON.stringify(run, null, 2)}</pre>
          </LayerDialog.Body>
        </LayerDialog.Content>
      </LayerDialog.Root>
    </Page>
  );
}
