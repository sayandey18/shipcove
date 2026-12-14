import { useState } from 'react';
import { call, errorPayload, getApi } from '../api';
import { EngineBanner } from '../components/EngineBanner';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, PageHeader, Spinner } from '../components/ui';
import { useStore } from '../state/store';
import type { AppErrorPayload, StudioSite } from '../../shared/types';

export function SitesScreen() {
  const { sites, refreshSites, setSites, setSelectedSiteId, setScreen } = useStore();
  const [manualPath, setManualPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppErrorPayload | null>(null);

  const addPath = async (p: string) => {
    setBusy(true);
    setError(null);
    try {
      setSites(await call(getApi().addSitePath(p)));
      setManualPath('');
    } catch (e) {
      setError(errorPayload(e));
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
      setError(errorPayload(e));
    }
  };

  const removePath = async (p: string) => {
    setBusy(true);
    setError(null);
    try {
      setSites(await call(getApi().removeSitePath(p)));
    } catch (e) {
      setError(errorPayload(e));
    } finally {
      setBusy(false);
    }
  };

  const list = sites.data?.sites ?? [];

  return (
    <div>
      <PageHeader
        title="Studio sites"
        description="WordPress Studio sites on this computer. WPShip reads each site's own database (Studio uses SQLite) and never assumes MySQL."
        actions={
          <Button onClick={() => void refreshSites()} busy={sites.loading}>
            Refresh
          </Button>
        }
      />
      <div className="space-y-6">
        <EngineBanner />
        {sites.error && <ErrorBox error={sites.error} title="Couldn't look for Studio sites" />}

        {sites.loading && !sites.data ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner /> Looking for Studio sites…
          </div>
        ) : list.length === 0 && !sites.error ? (
          <EmptyState title="No Studio sites found">
            Create a site in WordPress Studio, or add a site folder below if Studio keeps it somewhere else.
          </EmptyState>
        ) : (
          <ul className="grid gap-3">
            {list.map((site) => (
              <SiteRow
                key={site.id}
                site={site}
                onPublish={() => {
                  setSelectedSiteId(site.id);
                  setScreen('publish');
                }}
                onRemove={site.source === 'manual' ? () => void removePath(site.path) : undefined}
                busy={busy}
              />
            ))}
          </ul>
        )}

        {sites.data && (sites.data.warnings.length > 0 || sites.data.searched.length > 0) && (
          <details className="text-sm text-slate-500">
            <summary className="cursor-pointer select-none">Where WPShip looked</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 font-mono text-xs">
              {sites.data.searched.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            {sites.data.warnings.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-700">
                {sites.data.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </details>
        )}

        <Card title="Add a site folder">
          <form
            className="flex items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (manualPath.trim()) void addPath(manualPath.trim());
            }}
          >
            <div className="flex-1">
              <Field
                label="Folder path"
                placeholder="C:\Users\you\Studio\my-site"
                value={manualPath}
                onChange={(e) => setManualPath(e.target.value)}
                help="The folder that holds the site's wp-content."
              />
            </div>
            <Button onClick={() => void browse()} disabled={busy} className="mb-5">
              Browse…
            </Button>
            <Button type="submit" variant="primary" busy={busy} disabled={!manualPath.trim()} className="mb-5">
              Add
            </Button>
          </form>
          {error && (
            <div className="mt-3">
              <ErrorBox error={error} />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function SiteRow({ site, onPublish, onRemove, busy }: { site: StudioSite; onPublish: () => void; onRemove?: () => void; busy: boolean }) {
  return (
    <li className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="truncate font-medium text-slate-900">{site.name}</p>
          <Badge tone={site.database === 'sqlite' ? 'info' : site.database === 'mysql' ? 'neutral' : 'warn'}>
            {site.database === 'unknown' ? 'database unknown' : site.database === 'sqlite' ? 'SQLite' : 'MySQL'}
          </Badge>
          {site.source === 'manual' && <Badge>added by hand</Badge>}
        </div>
        <p className="mt-0.5 truncate font-mono text-xs text-slate-500" title={site.path}>
          {site.path}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          {[site.localUrl, site.wpVersion && `WordPress ${site.wpVersion}`, site.phpVersion && `PHP ${site.phpVersion}`].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        {onRemove && (
          <Button variant="ghost" onClick={onRemove} disabled={busy}>
            Remove
          </Button>
        )}
        <Button variant="primary" onClick={onPublish}>
          Publish…
        </Button>
      </div>
    </li>
  );
}
