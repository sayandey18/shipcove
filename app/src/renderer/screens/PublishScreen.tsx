import { useState } from 'react';
import { call, errorPayload, getApi } from '../api';
import { EngineBanner } from '../components/EngineBanner';
import { RunPanel } from '../components/RunPanel';
import { Badge, Button, Card, ErrorBox, KeyValue, Modal, PageHeader, Select } from '../components/ui';
import { isRunActive } from '../state/run';
import { useStore } from '../state/store';
import type { AppErrorPayload } from '../../shared/types';

export function PublishScreen() {
  const { info, sites, targets, run, dispatchRun, selectedSiteId, setSelectedSiteId, selectedTargetId, setSelectedTargetId, setScreen } = useStore();
  const [confirming, setConfirming] = useState(false);
  // On by default: replacing production's users would put local (often simple) admin passwords live.
  const [preserveUsers, setPreserveUsers] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<AppErrorPayload | null>(null);

  const siteList = sites.data?.sites ?? [];
  const targetList = targets.data ?? [];
  const site = siteList.find((s) => s.id === selectedSiteId) ?? null;
  const target = targetList.find((t) => t.id === selectedTargetId) ?? null;
  const engineWired = !!info.data?.engine.wired;
  const running = isRunActive(run.current);

  const blocker = !engineWired
    ? 'The deployment engine isn\'t connected in this build.'
    : running
      ? 'A publish or rollback is already running.'
      : !site
        ? 'Pick a Studio site to publish.'
        : !target
          ? 'Pick a Plesk target.'
          : !target.hasSecret
            ? 'This target has no saved secret. Edit it and add one.'
            : null;

  const start = async () => {
    if (!site || !target) return;
    setStarting(true);
    setError(null);
    try {
      const started = await call(getApi().startDeploy(site.id, target.id, { preserveUsers }));
      dispatchRun({ type: 'started', info: started, sourceLabel: site.name, targetLabel: target.productionUrl });
      setConfirming(false);
    } catch (e) {
      setError(errorPayload(e));
    } finally {
      setStarting(false);
    }
  };

  return (
    <div>
      <PageHeader title="Publish" description="Send a WordPress Studio site to your Plesk-hosted WordPress over HTTPS. Production is backed up before anything is replaced." />
      <div className="space-y-6">
        <EngineBanner />
        <Card>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <Select
                label="Studio site"
                value={selectedSiteId}
                onChange={setSelectedSiteId}
                disabled={running}
                placeholder={sites.loading ? 'Looking for sites…' : siteList.length ? 'Choose a site' : 'No sites found'}
                options={siteList.map((s) => ({ value: s.id, label: s.name }))}
              />
              {site ? (
                <p className="mt-1 truncate font-mono text-xs text-slate-500" title={site.path}>
                  {site.path}
                </p>
              ) : (
                <button type="button" className="mt-1 text-xs text-blue-700 hover:underline" onClick={() => setScreen('sites')}>
                  Manage sites
                </button>
              )}
            </div>
            <div>
              <Select
                label="Plesk target"
                value={selectedTargetId}
                onChange={setSelectedTargetId}
                disabled={running}
                placeholder={targetList.length ? 'Choose a target' : 'No targets saved'}
                options={targetList.map((t) => ({ value: t.id, label: `${t.name} (${t.productionUrl})` }))}
              />
              {target ? (
                <p className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                  <span className="truncate">{target.productionUrl}</span>
                  {target.lastConnection ? (
                    <Badge tone={target.lastConnection.ok ? 'good' : 'bad'}>{target.lastConnection.ok ? 'connected' : 'last test failed'}</Badge>
                  ) : (
                    <Badge>not tested</Badge>
                  )}
                </p>
              ) : (
                <button type="button" className="mt-1 text-xs text-blue-700 hover:underline" onClick={() => setScreen('targets')}>
                  Add a target
                </button>
              )}
            </div>
          </div>

          <div className="mt-6 flex flex-col items-center gap-2 border-t border-slate-100 pt-6">
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={!!blocker}
              className="inline-flex items-center gap-3 rounded-xl bg-blue-600 px-10 py-4 text-lg font-semibold text-white shadow-md transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 16V4m0 0-5 5m5-5 5 5M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Publish to Plesk
            </button>
            {blocker && <p className="text-sm text-slate-500">{blocker}</p>}
          </div>
        </Card>

        {run.current && <RunPanel run={run.current} />}
      </div>

      {confirming && site && target && (
        <Modal
          title="Publish this site to production?"
          onClose={() => !starting && setConfirming(false)}
          footer={
            <>
              <Button onClick={() => setConfirming(false)} disabled={starting} data-close>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void start()} busy={starting}>
                Publish now
              </Button>
            </>
          }
        >
          <KeyValue
            items={[
              ['From', <span key="s"><span className="font-medium">{site.name}</span><br /><span className="font-mono text-xs text-slate-500">{site.path}</span></span>],
              ['To', <span key="t" className="font-medium text-blue-700">{target.productionUrl}</span>],
              ['Target', target.name],
              ['Database', site.database === 'sqlite' ? 'SQLite in Studio, converted for MySQL on the server' : site.database === 'mysql' ? 'MySQL' : 'Detected during export'],
            ]}
          />
          <label className="mt-4 flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={preserveUsers} onChange={(e) => setPreserveUsers(e.target.checked)} disabled={starting} />
            <span>
              Keep production's user accounts
              <span className="block text-xs text-slate-500">
                Recommended. Production's users and passwords stay as they are, so post authors must already exist there.
              </span>
            </span>
          </label>
          {!preserveUsers && (
            <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-red-900">
              <span className="font-semibold">The live site's users will be replaced.</span> Every user account and password on {target.productionUrl} will be
              replaced by the ones from your local Studio site. If your local admin password is simple, it will become the live admin password.
            </p>
          )}
          <p className="mt-4 rounded-md bg-amber-50 p-3 text-amber-900">
            This replaces the database and the wp-content folders in the package (themes, plugins, uploads and so on) on {target.productionUrl}. The server backs up production first and
            only switches over at the end; you can roll back from History.
          </p>
          {error && (
            <div className="mt-4">
              <ErrorBox error={error} title="Couldn't start publishing" />
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
