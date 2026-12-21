import { useEffect, useRef, useState } from 'react';
import { CircleCheck, CircleAlert, ClipboardList, Download, Ellipsis, Plus, Server, Trash2, TriangleAlert, X } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { Alert, Badge, Button, Card, Divider, EmptyState, ErrorBox, Field, IconButton, Modal, PageHeader, SecretField, Skeleton, Tooltip, useDismiss } from '../components/ui';
import { useSavePlugin } from '../components/useSavePlugin';
import { ConnectionBadge } from './PublishScreen';
import { formatBytes, formatShortDateTime } from '../format';
import { useStore, type TargetsIntent } from '../state/store';
import { secretProtection, secureStorageFix } from '../../shared/platform-copy';
import { BUNDLED_RECEIVER_VERSION, isReceiverOutdated, UPDATE_RECEIVER_STEPS } from '../../shared/receiver';
import { hasErrors, liveTargetErrors, parseConnectionString, validateTargetInput, type FieldErrors } from '../../shared/validation';
import type { AppErrorPayload, TargetInput, TargetPublic } from '../../shared/types';

type Editing = { mode: 'create' } | { mode: 'edit'; target: TargetPublic };

const TIP_KEY = 'shipcove.pluginTipHidden';
const NOT_A_STRING = 'This is not a Shipcove connection string. It starts with "shipcove1.".';

export function TargetsScreen() {
  const { targets, refreshTargets, info, run, targetsIntent, clearTargetsIntent, preferences, showToast } = useStore();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<TargetPublic | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; error: AppErrorPayload } | null>(null);
  const [tipHidden, setTipHidden] = useState(() => localStorage.getItem(TIP_KEY) === '1');
  const plugin = useSavePlugin();
  const engineWired = !!info.data?.engine.wired;
  const busyTargetId = run.current && !run.current.outcome ? run.current.info.targetId : null;
  const list = targets.data ?? [];

  // Another screen asked for the add or edit form (setup checklist, "Edit target" on an error).
  // Picked up while rendering, so the dialog opens with the screen.
  const [handledIntent, setHandledIntent] = useState<TargetsIntent | null>(null);
  if (targetsIntent && targetsIntent !== handledIntent && (targetsIntent.kind === 'add' || targets.data)) {
    setHandledIntent(targetsIntent);
    if (targetsIntent.kind === 'add') setEditing({ mode: 'create' });
    else {
      const t = targets.data?.find((x) => x.id === targetsIntent.id);
      if (t) setEditing({ mode: 'edit', target: t });
    }
  }
  useEffect(() => {
    if (handledIntent && handledIntent === targetsIntent) clearTargetsIntent();
  }, [handledIntent, targetsIntent, clearTargetsIntent]);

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

  const hideTip = () => {
    localStorage.setItem(TIP_KEY, '1');
    setTipHidden(true);
  };

  const anyTesting = !!testing;
  const empty = !!targets.data && list.length === 0;

  return (
    <div>
      <PageHeader
        title="Target hosts"
        description={`Production WordPress sites running the Shipcove receiver plugin. Secrets are encrypted with ${secretProtection(info.data?.platform)} and never shown again after you save them.`}
        actions={
          !empty && (
            <Button variant="primary" icon={Plus} onClick={() => setEditing({ mode: 'create' })} disabled={anyTesting}>
              Add target
            </Button>
          )
        }
      />
      <div className="space-y-4">
        {!tipHidden && !empty && (
          <Alert
            tone="info"
            title="First time? Install the receiver plugin on your live site"
            actions={
              <>
                <Button icon={Download} onClick={() => void plugin.save()} busy={plugin.busy} disabled={anyTesting}>
                  Save plugin ZIP…
                </Button>
                <IconButton icon={X} label="Hide this tip" size={36} onClick={hideTip} />
              </>
            }
          >
            Save the plugin ZIP, upload it in WordPress under Plugins › Add New › Upload Plugin, activate it, then create an access key under Settings › Shipcove.
          </Alert>
        )}
        <PluginSaveResult saved={plugin.saved} error={plugin.error} />
        {targets.error && <ErrorBox error={targets.error} title="Couldn't load saved targets" />}

        {targets.loading && !targets.data ? (
          <LoadingTargets />
        ) : empty ? (
          <EmptyState
            square
            icon={Server}
            title="No target hosts yet"
            actions={
              <>
                <Button variant="primary" icon={Plus} onClick={() => setEditing({ mode: 'create' })}>
                  Add your first target
                </Button>
                <Button icon={Download} onClick={() => void plugin.save()} busy={plugin.busy}>
                  Save plugin ZIP…
                </Button>
              </>
            }
          >
            Install the Shipcove receiver plugin on your live WordPress site, then add its URL, key ID and secret here.
          </EmptyState>
        ) : (
          <ul className="space-y-4">
            {list.map((t) => (
              <TargetCard
                key={t.id}
                target={t}
                testing={testing === t.id}
                locked={anyTesting}
                engineWired={engineWired}
                runBusy={busyTargetId === t.id}
                error={rowError?.id === t.id ? rowError.error : null}
                onTest={() => void test(t)}
                onSavePlugin={() => void plugin.save()}
                savingPlugin={plugin.busy}
                onEdit={() => setEditing({ mode: 'edit', target: t })}
                onRemove={() => {
                  if (preferences.confirmRemovals) {
                    setDeleting(t);
                    return;
                  }
                  // "Ask before removing things" is off in Settings: remove straight away.
                  void call(getApi().deleteTarget(t.id))
                    .then(() => showToast('good', `${t.name} was removed`))
                    .catch((e: unknown) => showToast('bad', errorPayload(e).message))
                    .finally(() => void refreshTargets());
                }}
              />
            ))}
          </ul>
        )}
      </div>

      {editing && (
        <TargetForm
          editing={editing}
          storageOk={info.data?.storage.available !== false}
          platform={info.data?.platform}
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

function PluginSaveResult({ saved, error }: { saved: string | null; error: AppErrorPayload | null }) {
  if (error) return <ErrorBox error={error} title="Couldn't save the plugin ZIP" />;
  if (!saved) return null;
  return (
    <Alert tone="success" title="Plugin ZIP saved" icon={CircleCheck}>
      <span className="font-mono text-small break-all">{saved}</span>
    </Alert>
  );
}

/* ------------------------------------------------------------------ cards */

function TargetCard({
  target: t,
  testing,
  locked,
  engineWired,
  runBusy,
  error,
  onTest,
  onEdit,
  onRemove,
  onSavePlugin,
  savingPlugin,
}: {
  target: TargetPublic;
  testing: boolean;
  locked: boolean;
  engineWired: boolean;
  runBusy: boolean;
  error: AppErrorPayload | null;
  onTest: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onSavePlugin: () => void;
  savingPlugin: boolean;
}) {
  const c = t.lastConnection;
  let meta: React.ReactNode;
  if (!c) meta = 'No connection test yet';
  else if (!c.ok) meta = `Last connection test failed · ${formatShortDateTime(c.checkedAt)}`;
  else
    meta = (
      <>
        Key ID <span className="font-mono">{t.keyId}</span> · secret {t.hasSecret ? 'saved (encrypted)' : 'missing'} · Last checked {formatShortDateTime(c.checkedAt)}
        {c.maxUploadBytes ? ` · upload limit ${formatBytes(c.maxUploadBytes)}` : ''}
        {typeof c.diskFreeBytes === 'number' ? ` · ${formatBytes(c.diskFreeBytes)} free` : ''}
      </>
    );

  return (
    <Card as="li" className="p-4">
      <div className="flex items-start gap-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2" aria-hidden="true">
          <Server size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-body font-semibold text-ink">{t.name}</p>
            {testing ? <Badge tone="primary">testing</Badge> : <ConnectionBadge target={t} dot={false} />}
          </div>
          <a
            href={t.productionUrl}
            onClick={(e) => {
              e.preventDefault();
              window.open(t.productionUrl, '_blank', 'noopener');
            }}
            className="mt-1 block truncate text-body text-primary hover:underline"
          >
            {t.productionUrl}
          </a>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip tip={engineWired ? null : 'Needs the deployment engine'} align="end">
            <Button onClick={onTest} busy={testing} disabled={!engineWired || locked} className={testing ? '!border-primary/40 !bg-primary-tint !text-primary' : ''}>
              {testing ? 'Testing…' : 'Test connection'}
            </Button>
          </Tooltip>
          <Button variant="ghost" onClick={onEdit} disabled={runBusy || locked} className="ml-2">
            Edit
          </Button>
          <RowMenu name={t.name} disabled={runBusy || locked} onRemove={onRemove} />
        </div>
      </div>
      <p className="mt-2 pl-14 text-small text-ink-2">{meta}</p>
      {c?.ok && c.pluginVersion && isReceiverOutdated(c.pluginVersion) && (
        <Alert
          tone="warning"
          title={`Receiver plugin ${c.pluginVersion} on this site is out of date`}
          className="mt-3 rounded-lg"
          actions={
            <Button icon={Download} onClick={onSavePlugin} busy={savingPlugin}>
              Save plugin ZIP…
            </Button>
          }
        >
          This app comes with version {BUNDLED_RECEIVER_VERSION}. {UPDATE_RECEIVER_STEPS}
        </Alert>
      )}
      {error && (
        <Alert tone="danger" icon={TriangleAlert} title="Connection test failed" code={error.code} className="mt-3 rounded-lg">
          <p>{error.message}</p>
          {error.hint && <p>{error.hint}</p>}
        </Alert>
      )}
    </Card>
  );
}

function RowMenu({ name, disabled, onRemove }: { name: string; disabled: boolean; onRemove: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDismiss(open, ref, close);
  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <IconButton icon={Ellipsis} label={`More actions for ${name}`} size={36} onClick={() => setOpen((v) => !v)} disabled={disabled} aria-haspopup="menu" aria-expanded={open} />
      {open && (
        <div role="menu" aria-label={`More actions for ${name}`} className="absolute top-full right-0 z-30 mt-1 w-[132px] animate-pop rounded-lg border border-line bg-surface p-1 shadow-pop">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              close();
              onRemove();
            }}
            className="flex h-9 w-full items-center gap-2.5 rounded-md px-3 text-body font-medium text-danger-ink hover:bg-danger-tint focus-visible:bg-danger-tint focus-visible:outline-none"
          >
            <Trash2 size={16} aria-hidden="true" /> Remove
          </button>
        </div>
      )}
    </div>
  );
}

function LoadingTargets() {
  return (
    <ul className="space-y-4" aria-label="Loading targets">
      {[0, 1].map((i) => (
        <Card as="li" key={i} className="flex items-center gap-4 p-4">
          <Skeleton className="h-10 w-10 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
          <Skeleton className="h-9 w-32 rounded-lg" />
        </Card>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ add / edit */

function TargetForm({
  editing,
  storageOk,
  platform,
  onClose,
  onSaved,
}: {
  editing: Editing;
  storageOk: boolean;
  platform: string | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const initial = editing.mode === 'edit' ? editing.target : null;
  const blank: TargetInput = { name: '', productionUrl: '', keyId: '', secret: '' };
  const [form, setForm] = useState<TargetInput>({
    name: initial?.name ?? '',
    productionUrl: initial?.productionUrl ?? '',
    keyId: initial?.keyId ?? '',
    secret: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  // Set on the first save attempt; from then on every change re-checks the
  // form, so a red error clears as soon as its field is fixed.
  const [attemptedSave, setAttemptedSave] = useState(false);
  const [filled, setFilled] = useState(false);
  const [connectionError, setConnectionError] = useState<string | undefined>();
  const [pasting, setPasting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  const isCreate = editing.mode === 'create';

  const update = (next: TargetInput) => {
    setForm(next);
    setErrors(liveTargetErrors(next, isCreate, attemptedSave));
  };

  const set = (k: keyof TargetInput) => (e: React.ChangeEvent<HTMLInputElement>) => update({ ...form, [k]: e.target.value });

  const applyConnection = (value: string) => {
    const parsed = parseConnectionString(value);
    if (!parsed) {
      setConnectionError(NOT_A_STRING);
      return;
    }
    setConnectionError(undefined);
    setFilled(true);
    // The string holds the secret; only the form keeps it, until save.
    update({ ...form, ...parsed, name: form.name || hostnameOf(parsed.productionUrl) });
  };

  // Read the clipboard in the main process: the window itself has no clipboard permission.
  const paste = async () => {
    setPasting(true);
    try {
      const res = await call(getApi().readConnectionString());
      if (res.status === 'found') applyConnection(res.text);
      else setConnectionError(res.status === 'empty' ? 'The clipboard is empty. Copy the connection string first.' : NOT_A_STRING);
    } catch (e) {
      setConnectionError(errorPayload(e).message);
    } finally {
      setPasting(false);
    }
  };

  const clearFilled = () => {
    setFilled(false);
    setAttemptedSave(false);
    setErrors({});
    setForm(blank);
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
      title={isCreate ? 'Add a target host' : `Edit ${initial?.name}`}
      onClose={onClose}
      closeButton
      width="max-w-[600px]"
      footer={
        <>
          <Button onClick={onClose} data-close>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} busy={saving}>
            Save target
          </Button>
        </>
      }
    >
      {isCreate && !storageOk && (
        <Alert tone="warning" title="Secure storage isn't available" className="mb-4">
          Shipcove can't encrypt the secret on this computer, so it can't save a new target.
          {secureStorageFix(platform) ? ` ${secureStorageFix(platform)}` : ''}
        </Alert>
      )}
      {isCreate &&
        (filled ? (
          <p role="status" className="mb-4 flex h-11 items-center gap-2 rounded-lg border border-success-line bg-success-tint px-3 text-body text-success-ink">
            <CircleCheck size={16} className="text-success" aria-hidden="true" />
            Filled from connection string
            <span aria-hidden="true">·</span>
            <button type="button" onClick={clearFilled} className="font-semibold underline underline-offset-2 hover:no-underline">
              Clear
            </button>
          </p>
        ) : (
          <>
            <PasteBox error={connectionError} pasting={pasting} onPaste={() => void paste()} onPasteText={applyConnection} />
            <div className="my-4">
              <Divider>or enter the details</Divider>
            </div>
          </>
        ))}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name" value={form.name} onChange={set('name')} error={errors.name} placeholder="Company site (production)" />
        <Field
          label="Production URL"
          value={form.productionUrl}
          onChange={set('productionUrl')}
          error={errors.productionUrl}
          placeholder="https://www.example.com"
          help="The site's home URL. HTTPS is required."
          inputMode="url"
          spellCheck={false}
        />
        <Field
          label="Key ID"
          mono
          value={form.keyId}
          onChange={set('keyId')}
          error={errors.keyId}
          spellCheck={false}
          help={
            <>
              Shown when you create an access key under Settings › Shipcove, for example <span className="font-mono">wpk_3f9a1c2b7d4e5f60</span>.
            </>
          }
        />
        <SecretField
          label="Shared secret"
          value={form.secret}
          onChange={set('secret')}
          error={errors.secret}
          help={isCreate ? `Encrypted with ${secretProtection(platform)}. You will not see it again.` : 'Leave empty to keep the saved secret.'}
        />
        {!isCreate && initial?.hasSecret && (
          <p className="inline-flex h-7 items-center gap-1.5 rounded-full bg-success-tint px-2.5 text-small font-medium text-success-ink">
            <CircleCheck size={14} aria-hidden="true" /> secret saved (encrypted)
          </p>
        )}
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

function PasteBox({ error, pasting, onPaste, onPasteText }: { error?: string; pasting: boolean; onPaste: () => void; onPasteText: (text: string) => void }) {
  return (
    <div
      role="group"
      aria-label="Paste the connection string"
      // Ctrl+V / Cmd+V while the box (or its button) has focus works too.
      onPaste={(e) => {
        const text = e.clipboardData.getData('text/plain');
        if (!text) return;
        e.preventDefault();
        onPasteText(text);
      }}
      className={`flex items-start gap-3 rounded-lg border border-dashed p-3 ${error ? 'border-danger/50 bg-danger-tint' : 'border-primary/50 bg-primary-tint/60'}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-tint text-primary" aria-hidden="true">
        <ClipboardList size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-semibold text-ink">Paste the connection string</p>
        <p className="mt-0.5 text-body text-ink-2">
          Copy the <span className="font-mono text-small">shipcove1.…</span> string from Settings › Shipcove on the production site. We'll fill in the fields below.
        </p>
        {error && (
          <p role="alert" className="mt-1.5 flex items-center gap-1.5 text-small text-danger-ink">
            <CircleAlert size={14} className="shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
      </div>
      <Button onClick={onPaste} busy={pasting}>
        Paste
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------------ remove */

function DeleteTarget({ target, onClose, onDeleted }: { target: TargetPublic; onClose: () => void; onDeleted: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  return (
    <Modal
      title={`Remove ${target.name}?`}
      icon={{ icon: Trash2, tone: 'bad' }}
      closeButton
      width="max-w-[456px]"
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
        This removes the saved URL, key ID and encrypted secret from this computer. Nothing changes on <span className="text-primary">{target.productionUrl}</span>, and its backups
        stay on the server.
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
