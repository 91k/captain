import { useState } from 'react';
import { Button, ClipboardText, Empty, Input, LayerCard, LayerDialog, Switch, Table } from '@cloudflare/kumo';
import { KeyIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { api, useAction, useApi, type KeyInfo } from '../api';
import { Page, Waiting } from '../Page';
import { when } from '../words';

interface KeyList {
  required: boolean;
  alwaysRequired: boolean;
  keys: KeyInfo[];
}

export function Keys() {
  const { data, error, reload } = useApi<KeyList>('/keys');
  const { run, busy } = useAction();
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<KeyInfo | null>(null);
  const [name, setName] = useState('');
  const [created, setCreated] = useState('');

  const openCreate = () => { setName(''); setCreated(''); setCreating(true); };
  const create = () => {
    void run(async () => {
      setCreated((await api<{ key: string }>('/keys', 'POST', { name })).key);
      reload();
    });
  };

  return (
    <Page
      title="API keys"
      about="Programs send a key as a bearer token to use the API. A key cannot open this panel."
      action={<Button variant="primary" icon={PlusIcon} onClick={openCreate}>Create key</Button>}
    >
      {!data ? <Waiting error={error} /> : (
        <>
          <LayerCard className="flex items-center justify-between gap-6 bg-kumo-base px-5 py-4">
            <div className="grid gap-0.5">
              <h2 className="text-lg font-semibold">Require a key on this machine</h2>
              <p className="text-kumo-subtle">
                {data.alwaysRequired
                  ? 'Captain listens on the network, so every request needs a key.'
                  : data.required ? 'Programs on this machine need a key too.' : 'Right now, any program on this machine can send tasks without a key.'}
              </p>
            </div>
            <Switch
              aria-label="Require a key on this machine"
              checked={data.required}
              disabled={busy || data.alwaysRequired}
              onCheckedChange={(enabled) => run(async () => { await api('/keys/required', 'PUT', { enabled }); reload(); }, enabled ? 'Keys are now required' : 'Keys are now optional')}
            />
          </LayerCard>
          {data.keys.length === 0 ? (
            <Empty icon={<KeyIcon size={40} />} title="No keys yet" description="Create one for each program, so you can remove it without breaking the others." />
          ) : (
            <LayerCard className="overflow-x-auto p-0">
              <Table>
                <Table.Header>
                  <Table.Row>
                    <Table.Head>Name</Table.Head>
                    <Table.Head>Key</Table.Head>
                    <Table.Head>Created</Table.Head>
                    <Table.Head>Last used</Table.Head>
                    <Table.Head><span className="sr-only">Actions</span></Table.Head>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {data.keys.map((key) => (
                    <Table.Row key={key.id}>
                      <Table.Cell className="font-medium">{key.name}</Table.Cell>
                      <Table.Cell className="font-mono text-[0.9em]">{key.prefix}…</Table.Cell>
                      <Table.Cell className="nums whitespace-nowrap">{when(key.createdAt)}</Table.Cell>
                      <Table.Cell className="nums whitespace-nowrap">{key.lastUsedAt ? when(key.lastUsedAt) : 'Never'}</Table.Cell>
                      <Table.Cell className="text-right">
                        <Button variant="ghost" shape="square" size="sm" icon={TrashIcon} aria-label={`Delete ${key.name}`} onClick={() => setRemoving(key)} />
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </LayerCard>
          )}
        </>
      )}

      <LayerDialog.Root open={creating} onOpenChange={setCreating}>
        <LayerDialog.Content>
          <LayerDialog.Title>{created ? 'Copy your key now' : 'Create key'}</LayerDialog.Title>
          <LayerDialog.Description>{created ? 'Captain stores only a hash of it, so this is the only time you can see it.' : 'Name it after the program that will use it.'}</LayerDialog.Description>
          <LayerDialog.Body>
            {created ? <ClipboardText text={created} className="w-full" /> : (
              <form onSubmit={(event) => { event.preventDefault(); create(); }}>
                <Input label="Name" autoFocus required maxLength={60} placeholder="Checkout tests" value={name} onChange={(e) => setName(e.target.value)} />
              </form>
            )}
          </LayerDialog.Body>
          <LayerDialog.Actions dismissLabel={created ? 'Close' : 'Cancel'}>
            <LayerDialog.Action onClick={created ? () => setCreating(false) : create} loading={busy} disabled={!name.trim()}>
              {created ? 'Done' : 'Create key'}
            </LayerDialog.Action>
          </LayerDialog.Actions>
        </LayerDialog.Content>
      </LayerDialog.Root>

      <LayerDialog.Alert open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <LayerDialog.Content size="sm">
          <LayerDialog.Title>Delete key</LayerDialog.Title>
          <LayerDialog.Body>Programs that use “{removing?.name}” stop working at once.</LayerDialog.Body>
          <LayerDialog.Actions>
            <LayerDialog.Action
              variant="destructive"
              loading={busy}
              onClick={() => run(async () => { await api('/keys/' + removing!.id, 'DELETE'); setRemoving(null); reload(); }, 'Key deleted')}
            >
              Delete key
            </LayerDialog.Action>
          </LayerDialog.Actions>
        </LayerDialog.Content>
      </LayerDialog.Alert>
    </Page>
  );
}
