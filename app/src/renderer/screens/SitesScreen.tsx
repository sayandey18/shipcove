import { useRef, useState } from 'react';
import { ChevronDown, CircleAlert, Download, ExternalLink, Folder, FolderMinus, RefreshCw, TriangleAlert } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { Badge, Button, Card, CodeChip, EmptyState, ErrorBox, Field, LoadingStatus, Modal, PageHeader, Skeleton } from '../components/ui';
import { useStore } from '../state/store';
import { pullBlockedReason, siteLockReason } from '../state/run';
import { SiteAvatar } from '../components/SiteAvatar';
import { ExcludeRulesDialog } from '../components/ExcludeRulesDialog';
import { PullDialog } from '../components/PullDialog';
import type { AppErrorPayload, StudioSite } from '../../shared/types';

const STUDIO_URL = 'https://developer.wordpress.com/studio/';

export function SitesScreen() {
  const { sites, refreshSites, setSites, selectedSiteId, setSelectedSiteId, setScreen, run, preferences } = useStore();
  const [removing, setRemoving] = useState<StudioSite | null>(null);
  const [excluding, setExcluding] = useState<StudioSite | null>(null);
  const [pulling, setPulling] = useState<StudioSite | null>(null);
  // While a publish or rollback runs, only the site being worked on can be opened, and it can't be removed.
  const lockReason = siteLockReason(run.current);
  const [manualPath, setManualPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ payload: AppErrorPayload; path?: string } | null>(null);
  const addCard = useRef<HTMLDivElement>(null);

  const addPath = async (p: string) => {
    setBusy(true);
    setError(null);
    try {
      setSites(await call(getApi().addSitePath(p)));
      setManualPath('');
    } catch (e) {
      setError({ payload: errorPayload(e), path: p });
    } finally {
      setBusy(false);
    }
  };

  const browse = async () => {
    setError(null);
    try {
      const picked = await call(getApi().pickSiteFolder());
      if (picked) await addPath(picked);
    } catch (e) {
      setError({ payload: errorPayload(e) });
    }
  };

  const removePath = async (p: string) => {
    setBusy(true);
    setError(null);
    try {
      setSites(await call(getApi().removeSitePath(p)));
    } catch (e) {
      setError({ payload: errorPayload(e) });
    } finally {
      setBusy(false);
    }
  };

  const focusAdd = () => {
    const input = addCard.current?.querySelector('input');
    input?.focus();
    input?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const list = sites.data?.sites ?? [];
  const firstLoad = sites.loading && !sites.data;

  return (
    <div>
      <PageHeader
        title="Studio sites"
        description="WordPress Studio sites on this computer. Shipcove reads each site's own database (Studio uses SQLite) and never assumes MySQL."
        actions={
          <Button icon={RefreshCw} onClick={() => void refreshSites()} busy={sites.loading}>
            Refresh
          </Button>
        }
      />
      <div className="space-y-4">
        {sites.error && <ErrorBox error={sites.error} title="Couldn't look for Studio sites" />}

        {firstLoad ? (
          <LoadingList />
        ) : list.length === 0 && !sites.error ? (
          <EmptyState
            icon={Folder}
            title="No Studio sites found"
            actions={
              <>
                <Button variant="primary" onClick={focusAdd}>
                  Add a site folder
                </Button>
                <Button variant="ghost" iconRight={ExternalLink} onClick={() => window.open(STUDIO_URL, '_blank', 'noopener')}>
                  Get WordPress Studio
                </Button>
              </>
            }
          >
            Create a site in WordPress Studio, or add a site folder below if Studio keeps it somewhere else.
          </EmptyState>
        ) : list.length > 0 ? (
          <Card as="div" className="overflow-hidden">
            <ul className="divide-y divide-line">
              {list.map((site) => (
                <SiteRow
                  key={site.id}
                  site={site}
                  onPublish={() => {
                    setSelectedSiteId(site.id);
                    setScreen('publish');
                  }}
                  onExclude={() => setExcluding(site)}
                  onPull={() => setPulling(site)}
                  pullBlocked={pullBlockedReason(site, run.current)}
                  onRemove={site.source === 'manual' ? () => (preferences.confirmRemovals ? setRemoving(site) : void removePath(site.path)) : undefined}
                  busy={busy}
                  locked={lockReason ? (site.id === selectedSiteId ? { publish: null, remove: lockReason } : { publish: lockReason, remove: lockReason }) : undefined}
                />
              ))}
            </ul>
          </Card>
        ) : null}

        {sites.data && list.length > 0 && (sites.data.warnings.length > 0 || sites.data.searched.length > 0) && (
          <WhereWeLooked searched={sites.data.searched} warnings={sites.data.warnings} />
        )}

        {!firstLoad && (
          <div ref={addCard}>
            <AddFolderCard
              value={manualPath}
              onChange={(v) => {
                setManualPath(v);
                if (error?.path) setError(null);
              }}
              onAdd={() => manualPath.trim() && void addPath(manualPath.trim())}
              onBrowse={() => void browse()}
              onDrop={(p) => void addPath(p)}
              busy={busy}
              error={error}
            />
          </div>
        )}
      </div>
      {excluding && <ExcludeRulesDialog site={excluding} onClose={() => setExcluding(null)} />}
      {pulling && <PullDialog site={pulling} onClose={() => setPulling(null)} />}
      {removing && (
        <Modal
          title={`Remove ${removing.name} from Shipcove?`}
          icon={{ icon: FolderMinus, tone: 'warn' }}
          width="max-w-[456px]"
          onClose={() => setRemoving(null)}
          footer={
            <>
              <Button onClick={() => setRemoving(null)} data-close>
                Keep it
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  const p = removing.path;
                  setRemoving(null);
                  void removePath(p);
                }}
              >
                Remove site folder
              </Button>
            </>
          }
        >
          <p>
            Shipcove stops listing this folder. Nothing is deleted: the site stays at <span className="font-mono text-small break-all text-ink">{removing.path}</span> and you can add it again any time.
          </p>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ rows */


function SiteRow({
  site,
  onPublish,
  onExclude,
  onPull,
  pullBlocked,
  onRemove,
  busy,
  locked,
}: {
  site: StudioSite;
  onPublish: () => void;
  onExclude: () => void;
  onPull: () => void;
  /** Why this site can't be pulled into right now, if it can't. */
  pullBlocked: string | null;
  onRemove?: () => void;
  busy: boolean;
  /** Why the row's buttons can't be used while a run is going. */
  locked?: { publish: string | null; remove: string | null };
}) {
  const meta = [site.localUrl, site.wpVersion && `WordPress ${site.wpVersion}`, site.phpVersion && `PHP ${site.phpVersion}`].filter(Boolean).join(' · ');
  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <SiteAvatar site={site} size={32} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-body font-semibold text-ink">{site.name}</p>
          {site.database === 'unknown' ? <Badge tone="warn">database unknown</Badge> : <Badge>{site.database === 'sqlite' ? 'SQLite' : 'MySQL'}</Badge>}
          {site.source === 'manual' && <Badge>added by hand</Badge>}
        </div>
        <p className="truncate font-mono text-caption text-ink-2" title={site.path}>
          {site.path}
        </p>
        {meta && <p className="truncate text-caption text-ink-3">{meta}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="ghost" onClick={onPull} disabled={!!pullBlocked} title={pullBlocked ?? 'Replace this Studio site with a copy of a live site'}>
          Pull from live…
        </Button>
        <Button variant="ghost" onClick={onExclude}>
          Don't publish…
        </Button>
        {onRemove && (
          <Button variant="ghost" onClick={onRemove} disabled={busy || !!locked?.remove} title={locked?.remove ?? undefined}>
            Remove
          </Button>
        )}
        <Button variant="primary" onClick={onPublish} disabled={!!locked?.publish} title={locked?.publish ?? undefined}>
          Publish…
        </Button>
      </div>
    </li>
  );
}

function LoadingList() {
  return (
    <Card as="div" className="overflow-hidden">
      <ul className="divide-y divide-line" aria-hidden="true">
        {[126, 103, 110].map((w, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-4">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3" style={{ width: w }} />
              <Skeleton className="h-2" style={{ width: w * 2 }} />
            </div>
            <Skeleton className="h-8 w-24 rounded-lg" />
          </li>
        ))}
      </ul>
      <LoadingStatus>Looking for Studio sites…</LoadingStatus>
    </Card>
  );
}

/* ------------------------------------------------------------------ where we looked */

function WhereWeLooked({ searched, warnings }: { searched: string[]; warnings: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Card as="div">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-full items-center gap-2.5 rounded-lg px-4 text-left text-body font-semibold text-ink hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Folder size={16} className="text-ink-2" aria-hidden="true" />
        Where Shipcove looked
        {warnings.length > 0 && !open && (
          <Badge tone="warn">
            {warnings.length} {warnings.length === 1 ? 'note' : 'notes'}
          </Badge>
        )}
        <ChevronDown size={16} className={`ml-auto text-ink-2 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="space-y-1 border-t border-line px-4 pt-3 pb-3">
          <ul className="space-y-1">
            {searched.map((p) => (
              <li key={p} className="flex items-center gap-2 font-mono text-caption text-ink-2">
                <Folder size={13} className="shrink-0 text-ink-3" aria-hidden="true" />
                <span className="truncate">{p}</span>
              </li>
            ))}
          </ul>
          {warnings.map((w) => (
            <p key={w} className="mt-2 flex items-center gap-2 rounded-lg bg-warning-tint px-3 py-2 text-small text-warning-ink">
              <TriangleAlert size={14} className="shrink-0" aria-hidden="true" />
              {w}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ add folder */

function AddFolderCard({
  value,
  onChange,
  onAdd,
  onBrowse,
  onDrop,
  busy,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  onAdd: () => void;
  onBrowse: () => void;
  onDrop: (path: string) => void;
  busy: boolean;
  error: { payload: AppErrorPayload; path?: string } | null;
}) {
  const [over, setOver] = useState(false);
  const errorId = 'add-folder-error';
  const pathError = error && error.path !== undefined;
  return (
    <Card className="p-4">
      <h2 className="text-h2 font-semibold text-ink">Add a site folder</h2>
      <form
        className="mt-3 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onAdd();
          else e.currentTarget.querySelector('input')?.focus();
        }}
      >
        <div className="flex-1">
          <Field
            label="Folder path"
            icon={Folder}
            mono
            placeholder="C:\Users\you\Studio\my-site"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            invalid={!!pathError}
            describedBy={error ? errorId : undefined}
            spellCheck={false}
          />
        </div>
        <Button onClick={onBrowse} disabled={busy} className="h-10">
          Browse…
        </Button>
        <Button type="submit" variant="primary" busy={busy} className="h-10">
          Add
        </Button>
      </form>
      {error && (
        <div id={errorId} className="mt-1">
          {pathError ? (
            <p role="alert" className="flex items-center gap-2 rounded-lg border border-danger-line bg-danger-tint px-3 py-2 text-body text-danger-ink">
              <CircleAlert size={16} className="shrink-0 text-danger" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">
                {error.payload.code === 'PATH_NOT_FOUND' ? (
                  <>
                    This folder doesn't exist or can't be read: <span className="font-mono text-small">{error.path}</span>
                  </>
                ) : (
                  error.payload.message
                )}
              </span>
              <CodeChip code={error.payload.code} />
            </p>
          ) : (
            <ErrorBox error={error.payload} />
          )}
        </div>
      )}
      <p className="mt-1.5 text-small text-ink-3">The folder that holds the site's wp-content.</p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (!file) return;
          const path = getApi().pathForFile(file);
          if (path) onDrop(path);
        }}
        className={`mt-3 flex h-9 items-center justify-center gap-2 rounded-lg border border-dashed text-body ${
          over ? 'border-primary bg-primary-tint text-primary-ink' : 'border-ink-4/60 bg-canvas text-ink-2'
        }`}
      >
        <Download size={14} aria-hidden="true" /> or drop a folder here
      </div>
    </Card>
  );
}
