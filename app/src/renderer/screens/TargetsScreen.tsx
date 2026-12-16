import { useState } from 'react';
import { call, errorPayload, getApi } from '../api';
import { EngineBanner } from '../components/EngineBanner';
import { Badge, Button, EmptyState, ErrorBox, Field, Modal, PageHeader, Spinner } from '../components/ui';
import { formatBytes, formatDateTime } from '../format';
import { useStore } from '../state/store';
import { hasErrors, liveTargetErrors, parseConnectionString, validateTargetInput, type FieldErrors } from '../../shared/validation';
import type { AppErrorPayload, TargetInput, TargetPublic } from '../../shared/types';

type Editing = { mode: 'create' } | { mode: 'edit'; target: TargetPublic };

export function TargetsScreen() {
  const { targets, refreshTargets, info, run } = useStore();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<TargetPublic | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; error: AppErrorPayload } | null>(null);
  const engineWired = !!info.data?.engine.wired;
  const busyTargetId = run.current && !run.current.outcome ? run.current.info.targetId : null;

  const test = async (t: TargetPublic) => {
    setTesting(t.id);
    setRowError(null);
    try {
      await call(getApi().testTarget(t.id));
    } catch (e) {
      setRowError({ id: t.id, error: errorPayload(e) });
    } finally {
      setTesting(null);
      await refreshTargets();
    }
  };

  const list = targets.data ?? [];

  return (
    <div>
      <PageHeader
        title="Plesk targets"
        description="Production WordPress sites running the WPShip receiver plugin. Secrets are encrypted with your Windows account and never shown again after you save them."
        actions={
          <Button variant="primary" onClick={() => setEditing({ mode: 'create' })}>
            Add target
          </Button>
        }
      />
      <div className="space-y-6">
        <EngineBanner />
        <ReceiverPluginCard />
        {targets.error && <ErrorBox error={targets.error} title="Couldn't load saved targets" />}
        {targets.loading && !targets.data ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner /> Loading targets…
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            title="No Plesk targets yet"
            action={
              <Button variant="primary" onClick={() => setEditing({ mode: 'create' })}>
                Add your first target
              </Button>
            }
          >
            Install the WPShip receiver plugin on your Plesk WordPress site, then add its URL, key ID and secret here.
          </EmptyState>
        ) : (
          <ul className="grid gap-3">
            {list.map((t) => (
              <li key={t.id} className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate font-medium text-slate-900">{t.name}</p>
                      <ConnectionBadge target={t} />
                    </div>
                    <p className="mt-0.5 truncate text-sm text-blue-700">{t.productionUrl}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Key ID <span className="font-mono">{t.keyId}</span> · secret {t.hasSecret ? 'saved (encrypted)' : 'missing'}
                    </p>
                    {t.lastConnection && (
                      <p className="mt-1 text-xs text-slate-500">
                        Last checked {formatDateTime(t.lastConnection.checkedAt)}: {t.lastConnection.message}
                        {t.lastConnection.maxUploadBytes ? ` · upload limit ${formatBytes(t.lastConnection.maxUploadBytes)}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      onClick={() => void test(t)}
                      busy={testing === t.id}
                      disabled={!engineWired || !!testing}
                      title={engineWired ? 'Checks the receiver plugin answers and accepts this key' : 'Needs the deployment engine'}
                    >
                      Test connection
                    </Button>
                    <Button onClick={() => setEditing({ mode: 'edit', target: t })} disabled={busyTargetId === t.id}>
                      Edit
                    </Button>
                    <Button variant="ghost" onClick={() => setDeleting(t)} disabled={busyTargetId === t.id}>
                      Remove
                    </Button>
                  </div>
                </div>
                {rowError?.id === t.id && (
                  <div className="mt-3">
                    <ErrorBox error={rowError.error} title="Connection test failed" />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing && (
        <TargetForm
          editing={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await refreshTargets();
          }}
        />
      )}
      {deleting && (
        <DeleteTarget
          target={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={async () => {
            setDeleting(null);
            await refreshTargets();
          }}
        />
      )}
    </div>
  );
}

function ConnectionBadge({ target }: { target: TargetPublic }) {
  if (!target.lastConnection) return <Badge>not tested</Badge>;
  return target.lastConnection.ok ? <Badge tone="good">connected</Badge> : <Badge tone="bad">connection failed</Badge>;
}

function TargetForm({ editing, onClose, onSaved }: { editing: Editing; onClose: () => void; onSaved: () => Promise<void> }) {
  const initial = editing.mode === 'edit' ? editing.target : null;
  const [form, setForm] = useState<TargetInput>({
    name: initial?.name ?? '',
    productionUrl: initial?.productionUrl ?? 'https://',
    keyId: initial?.keyId ?? '',
    secret: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  // Set on the first save attempt; from then on every change re-checks the
  // form, so a red error clears as soon as its field is fixed.
  const [attemptedSave, setAttemptedSave] = useState(false);
  const [connection, setConnection] = useState('');
  const [connectionError, setConnectionError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  const isCreate = editing.mode === 'create';

  const update = (next: TargetInput) => {
    setForm(next);
    setErrors(liveTargetErrors(next, isCreate, attemptedSave));
  };

  const set = (k: keyof TargetInput) => (e: React.ChangeEvent<HTMLInputElement>) => update({ ...form, [k]: e.target.value });

  const applyConnection = (value: string) => {
    setConnection(value);
    if (!value.trim()) {
      setConnectionError(undefined);
      return;
    }
    const parsed = parseConnectionString(value);
    if (!parsed) {
      setConnectionError('This is not a WPShip connection string. It starts with "wpship1.".');
      return;
    }
    setConnectionError(undefined);
    update({ ...form, ...parsed, name: form.name || hostnameOf(parsed.productionUrl) });
    // The string holds the secret; don't keep a second copy in the form.
    setConnection('');
  };

  const save = async () => {
    const v = validateTargetInput(form, isCreate);
    setAttemptedSave(true);
    setErrors(v);
    if (hasErrors(v)) return;
    setSaving(true);
    setError(null);
    const input: TargetInput = { name: form.name, productionUrl: form.productionUrl, keyId: form.keyId, ...(form.secret ? { secret: form.secret } : {}) };
    try {
      if (editing.mode === 'create') await call(getApi().createTarget(input));
      else await call(getApi().updateTarget(editing.target.id, input));
      // Drop the secret from memory as soon as it is saved.
      setForm((f) => ({ ...f, secret: '' }));
      await onSaved();
    } catch (e) {
      setError(errorPayload(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isCreate ? 'Add a Plesk target' : `Edit ${initial?.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-close>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} busy={saving}>
            {isCreate ? 'Save target' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field
          label="Connection string (optional)"
          type="password"
          autoComplete="off"
          value={connection}
          onChange={(e) => applyConnection(e.target.value)}
          error={connectionError}
          help="Paste the wpship1.… string from Settings › WPShip on the production site to fill in the fields below."
        />
        <Field label="Name" value={form.name} onChange={set('name')} error={errors.name} placeholder="Company site (production)" />
        <Field
          label="Production URL"
          value={form.productionUrl}
          onChange={set('productionUrl')}
          error={errors.productionUrl}
          placeholder="https://www.example.com"
          help="The site's home URL. HTTPS is required."
        />
        <Field label="Key ID" value={form.keyId} onChange={set('keyId')} error={errors.keyId} help="Shown when you create an access key under Settings › WPShip, for example wpk_3f9a1c2b7d4e5f60." />
        <Field
          label="Shared secret"
          type="password"
          autoComplete="off"
          value={form.secret}
          onChange={set('secret')}
          error={errors.secret}
          help={isCreate ? 'Encrypted with your Windows account. You will not see it again.' : 'Leave empty to keep the saved secret.'}
        />
        <button type="submit" hidden />
      </form>
      {error && (
        <div className="mt-4">
          <ErrorBox error={error} />
        </div>
      )}
    </Modal>
  );
}

function DeleteTarget({ target, onClose, onDeleted }: { target: TargetPublic; onClose: () => void; onDeleted: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  return (
    <Modal
      title={`Remove ${target.name}?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-close>
            Keep it
          </Button>
          <Button
            variant="danger"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await call(getApi().deleteTarget(target.id));
                await onDeleted();
              } catch (e) {
                setError(errorPayload(e));
                setBusy(false);
              }
            }}
          >
            Remove target
          </Button>
        </>
      }
    >
      <p>
        This removes the saved URL, key ID and encrypted secret from this computer. Nothing changes on <span className="font-medium">{target.productionUrl}</span>, and its
        backups stay on the server.
      </p>
      {error && (
        <div className="mt-4">
          <ErrorBox error={error} />
        </div>
      )}
    </Modal>
  );
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function ReceiverPluginCard() {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      setSaved(await call(getApi().saveReceiverPlugin()));
    } catch (e) {
      setError(errorPayload(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
      <div className="flex items-center justify-between gap-4">
        <div className="text-sm">
          <p className="font-medium text-slate-900">First time? Install the receiver plugin on your Plesk site</p>
          <p className="mt-0.5 text-slate-500">
            Save the plugin ZIP, upload it in WordPress under Plugins › Add New › Upload Plugin, activate it, then create an access key under Settings › WPShip.
          </p>
        </div>
        <Button onClick={() => void save()} busy={busy} className="shrink-0">
          Save plugin ZIP…
        </Button>
      </div>
      {saved && <p className="mt-2 text-sm text-emerald-700">Saved to {saved}</p>}
      {error && (
        <div className="mt-3">
          <ErrorBox error={error} />
        </div>
      )}
    </div>
  );
}
