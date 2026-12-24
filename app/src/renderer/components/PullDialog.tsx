import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, Download, LoaderCircle } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { Button, Callout, ErrorBox, Modal, Switch } from './ui';
import { formatBytes, formatRelative } from '../format';
import { isRunActive, type RunView } from '../state/run';
import { useStore } from '../state/store';
import type { AppErrorPayload, PullUndoInfo, StudioSite, TargetPublic } from '../../shared/types';

/**
 * Replaces a Studio site with a live site: the live database (moved to the
 * Studio site's address), themes, plugins and, when chosen, uploads. Shipcove
 * keeps a copy of the Studio site first, and Undo puts it back. The progress
 * of the pull is shown in the dialog itself, so it never mixes with a publish.
 */
export function PullDialog({ site, onClose }: { site: StudioSite; onClose: () => void }) {
  const { targets, run, dispatchRun } = useStore();
  const list = targets.data ?? [];
  const [targetId, setTargetId] = useState<string>(list[0]?.id ?? '');
  const [uploads, setUploads] = useState(true);
  const [error, setError] = useState<AppErrorPayload | null>(null);
  const [starting, setStarting] = useState(false);
  const [undo, setUndo] = useState<PullUndoInfo | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undone, setUndone] = useState(false);

  const current = run.current && run.current.info.kind === 'pull' && run.current.info.siteId === site.id ? run.current : null;
  const busyElsewhere = isRunActive(run.current) && !current;
  const finished = current?.outcome;

  useEffect(() => {
    if (current && !finished) return;
    let cancelled = false;
    call(getApi().pullUndoInfo(site.id)).then(
      (info) => !cancelled && setUndo(info),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [site.id, current, finished]);

  const target: TargetPublic | undefined = list.find((t) => t.id === targetId);

  const start = async () => {
    if (!target) return;
    setStarting(true);
    setError(null);
    setUndone(false);
    try {
      const info = await call(getApi().startPull(site.id, target.id, { uploads }));
      dispatchRun({ type: 'started', info, sourceLabel: site.name, targetLabel: target.productionUrl });
    } catch (e) {
      setError(errorPayload(e));
    } finally {
      setStarting(false);
    }
  };

  const undoPull = async () => {
    setUndoing(true);
    setError(null);
    try {
      await call(getApi().undoPull(site.id));
      setUndo(null);
      setUndone(true);
    } catch (e) {
      setError(errorPayload(e));
    } finally {
      setUndoing(false);
    }
  };

  const stop = async (runId: string) => {
    dispatchRun({ type: 'cancel-requested' });
    try {
      await call(getApi().cancelRun(runId));
    } catch (e) {
      setError(errorPayload(e));
    }
  };

  const close = () => {
    if (current && finished) dispatchRun({ type: 'dismissed' });
    onClose();
  };

  if (current) {
    return (
      <Modal
        title={`Pull into ${site.name}`}
        icon={{ icon: Download, tone: 'primary' }}
        onClose={finished ? close : () => undefined}
        footer={
          finished ? (
            <>
              {finished.status === 'succeeded' && undo && (
                <Button onClick={() => void undoPull()} busy={undoing}>
                  Undo pull
                </Button>
              )}
              <Button variant="primary" onClick={close} data-close>
                Close
              </Button>
            </>
          ) : (
            <Button onClick={() => void stop(current.info.runId)} disabled={current.cancelRequested}>
              Stop
            </Button>
          )
        }
      >
        {current.cancelRequested && (
          <p className="mb-3 text-small text-ink-2">
            {current.steps.find((s) => s.status === 'running')?.id === 'pull_import'
              ? 'Stopping after the import finishes'
              : 'Stopping…'}
          </p>
        )}
        <PullProgress run={current} />
        {finished?.status === 'succeeded' && !undone && (
          <div className="mt-4">
            <Callout tone="success" title="The Studio site now has the live site's content">
              Open the site in WordPress Studio to look at it. Log in with the live site's username and password. A copy of the Studio site from before is kept; Undo
              pull puts it back.
            </Callout>
          </div>
        )}
        {undone && (
          <div className="mt-4">
            <Callout tone="success">The Studio site is back as it was before the pull.</Callout>
          </div>
        )}
        {finished?.status === 'failed' && (
          <div className="mt-4">
            <ErrorBox error={finished.error} title="The pull didn't finish" />
            <p className="mt-2 text-small text-ink-2">The Studio site is as it was before. Nothing on the live site was changed.</p>
          </div>
        )}
        {finished?.status === 'cancelled' && <p className="mt-4 text-small text-ink-2">Stopped. The Studio site is as it was before.</p>}
        {error && (
          <div className="mt-4">
            <ErrorBox error={error} />
          </div>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title={`Pull the live site into ${site.name}`}
      icon={{ icon: Download, tone: 'primary' }}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-close>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => void start()} busy={starting} disabled={!target || busyElsewhere}>
            Replace the Studio site
          </Button>
        </>
      }
    >
      <p>
        Brings a live site's posts, pages, settings, users, themes and plugins into this Studio site, so you can work on a copy of what is live. Nothing on the
        live site changes.
      </p>
      {list.length === 0 ? (
        <div className="mt-4">
          <Callout tone="warning" title="Add a target host first">
            Pulling needs the live site's connection, the same one you publish with.
          </Callout>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-small font-medium text-ink">From</span>
            <select
              className="h-9 w-full rounded-control border border-line bg-surface px-2.5 text-body text-ink focus-visible:outline-2 focus-visible:outline-primary"
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              aria-label="Live site to pull from"
            >
              {list.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.productionUrl})
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p id="pull-uploads-label" className="text-small font-medium text-ink">
                Bring the live site's media
              </p>
              <p className="text-caption text-ink-3">Turn this off to keep the Studio site's own uploads folder, which is quicker on a site with many images.</p>
            </div>
            <Switch checked={uploads} onChange={setUploads} labelledBy="pull-uploads-label" />
          </div>
          <Callout tone="warning" title="This replaces the Studio site">
            Its database, themes and plugins{uploads ? ' and uploads' : ''} are replaced with the live site's, users and passwords included. Shipcove keeps a copy
            of the Studio site first, and Undo pull puts it back. Needs WordPress Studio on this computer and Shipcove Receiver 1.3.0 on the live site.
          </Callout>
          {undo && (
            <p className="text-small text-ink-2">
              The last pull from {undo.sourceUrl} was {formatRelative(undo.at)}. A new pull replaces the copy kept then.{' '}
              <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => void undoPull()} disabled={undoing}>
                Undo that pull
              </button>
            </p>
          )}
          {undone && <Callout tone="success">The Studio site is back as it was before the pull.</Callout>}
          {busyElsewhere && <p className="text-small text-ink-2">Wait for the running publish or rollback to finish first.</p>}
        </div>
      )}
      {error && (
        <div className="mt-4">
          <ErrorBox error={error} />
        </div>
      )}
    </Modal>
  );
}

function PullProgress({ run }: { run: RunView }) {
  const progress = run.progress;
  return (
    <div>
      <ol className="space-y-2" aria-label="Pull steps">
        {run.steps.map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-small">
            {s.status === 'done' ? (
              <CircleCheck size={16} className="text-good" aria-hidden="true" />
            ) : s.status === 'running' ? (
              <LoaderCircle size={16} className="animate-spin text-primary" aria-hidden="true" />
            ) : s.status === 'failed' ? (
              <CircleAlert size={16} className="text-bad" aria-hidden="true" />
            ) : (
              <span className="inline-block h-4 w-4 rounded-full border border-line" aria-hidden="true" />
            )}
            <span className={s.status === 'pending' || s.status === 'skipped' ? 'text-ink-3' : 'text-ink'}>{s.label}</span>
            <span className="sr-only">{s.status}</span>
            {s.status === 'running' && progress?.step === s.id && progress.total > 0 && (
              <span className="ml-auto text-caption text-ink-3">
                {progress.unit === 'bytes' ? `${formatBytes(progress.current)} of ${formatBytes(progress.total)}` : `${Math.round((progress.current / progress.total) * 100)}%`}
              </span>
            )}
          </li>
        ))}
      </ol>
      {run.logs.length > 0 && <p className="mt-3 truncate text-caption text-ink-3">{run.logs[run.logs.length - 1]?.message}</p>}
    </div>
  );
}
