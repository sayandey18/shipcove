import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Database, FolderOpen, TriangleAlert } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { formatBytes } from '../format';
import { Button, ErrorBox, Skeleton } from './ui';
import { groupSkipped, previewSummary } from '../preview-text';
import type { AppErrorPayload, PublishPreview as Preview, PublishScope } from '../../shared/types';

const SHOWN_PER_REASON = 5;

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface PreviewState {
  siteId: string;
  preview: Preview | null;
  error: AppErrorPayload | null;
}

/** Works out what publishing the site would send, once per site, for the confirm dialog. Null while it loads. */
export function usePublishPreview(siteId: string): PreviewState | null {
  const [state, setState] = useState<PreviewState | null>(null);
  useEffect(() => {
    let cancelled = false;
    call(getApi().previewPublish(siteId)).then(
      (preview) => !cancelled && setState({ siteId, preview, error: null }),
      (e) => !cancelled && setState({ siteId, preview: null, error: errorPayload(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [siteId]);
  return state?.siteId === siteId ? state : null;
}

/**
 * The "What will be published" part of the confirm dialog: worked out on this
 * computer when the dialog opens, from the same file rules the package uses.
 * It informs; it never blocks the publish (a real problem stops the publish
 * itself, with the same message).
 */
export function PublishPreview({ state: current, scope = 'full' }: { state: PreviewState | null; scope?: PublishScope }) {
  const [showSkipped, setShowSkipped] = useState(false);

  return (
    <section aria-label="What will be published" className="mt-5 rounded-lg border border-line px-4 py-3">
      <h3 className="text-body font-semibold text-ink">What will be published</h3>
      {!current ? (
        <div className="mt-2 space-y-2" role="status" aria-label="Checking what will be published">
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ) : current.error ? (
        <div className="mt-2">
          <ErrorBox error={current.error} title="Couldn't check what will be published" />
        </div>
      ) : current.preview ? (
        <PreviewBody preview={current.preview} scope={scope} showSkipped={showSkipped} onToggle={() => setShowSkipped((v) => !v)} />
      ) : null}
    </section>
  );
}

function PreviewBody({ preview: p, scope, showSkipped, onToggle }: { preview: Preview; scope: PublishScope; showSkipped: boolean; onToggle: () => void }) {
  if (scope === 'database') {
    return (
      <div className="mt-1.5 space-y-2.5">
        <p className="text-body text-ink-2">{sentence(previewSummary(p, scope))}.</p>
      </div>
    );
  }
  const groups = groupSkipped(p.skipped);
  const warnings = groups.filter((g) => g.warn);
  return (
    <div className="mt-1.5 space-y-2.5">
      <p className="text-body text-ink-2">{sentence(previewSummary(p, scope))}.</p>
      <ul aria-label="Files by folder" className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2">
          {p.files.byFolder.map((f) => (
            <li key={f.folder} className="flex items-center gap-1.5">
              <FolderOpen size={14} className="text-ink-3" aria-hidden="true" />
              <span className="font-medium text-ink">{f.folder}</span> {formatBytes(f.bytes)}
            </li>
          ))}
          {scope !== 'files' && (
            <li className="flex items-center gap-1.5">
              <Database size={14} className="text-ink-3" aria-hidden="true" />
              <span className="font-medium text-ink">database</span> {p.database.tables} tables
            </li>
          )}
        </ul>
      {p.keptLiveFolders?.length ? (
        <p className="text-small text-ink-2">
          The live site keeps its own <span className="font-medium text-ink">{joinNames(p.keptLiveFolders)}</span>{' '}
          {p.keptLiveFolders.length === 1 ? 'folder' : 'folders'}: .deployignore or this site's Don't publish list leaves{' '}
          {p.keptLiveFolders.length === 1 ? 'it' : 'them'} out.
        </p>
      ) : null}
      {p.excludedByList ? (
        <p className="text-small text-ink-2">
          This site's Don't publish list leaves out {p.excludedByList.toLocaleString('en-US')} {p.excludedByList === 1 ? 'item' : 'items'}. Change it on
          Studio sites.
        </p>
      ) : null}
      {warnings.map((g) => (
        <p key={g.reason} className="flex items-start gap-2 text-small text-warning-ink">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-mono break-all">{g.paths.slice(0, 3).join(', ')}</span>
            {g.paths.length > 3 ? ` and ${g.paths.length - 3} more` : ''}: {g.reason}.
          </span>
        </p>
      ))}
      {p.skippedTotal > 0 && (
        <div>
          <Button variant="link" size="sm" iconRight={showSkipped ? ChevronUp : ChevronDown} onClick={onToggle} aria-expanded={showSkipped}>
            {showSkipped ? 'Hide what is left out' : `Show what is left out (${p.skippedTotal.toLocaleString('en-US')})`}
          </Button>
          {showSkipped && (
            <ul aria-label="Left out of the publish" className="mt-1.5 max-h-56 space-y-2 overflow-y-auto pr-1">
              {groups.map((g) => (
                <li key={g.reason} className="text-small">
                  <p className={g.warn ? 'font-medium text-warning-ink' : 'font-medium text-ink'}>
                    {sentence(g.reason)} ({g.paths.length})
                  </p>
                  <p className="mt-0.5 font-mono text-caption break-all text-ink-2">
                    {g.paths.slice(0, SHOWN_PER_REASON).join(' · ')}
                    {g.paths.length > SHOWN_PER_REASON ? ` · and ${g.paths.length - SHOWN_PER_REASON} more` : ''}
                  </p>
                </li>
              ))}
              {p.skippedTotal > p.skipped.length && (
                <li className="text-small text-ink-2">Only the first {p.skipped.length} of {p.skippedTotal.toLocaleString('en-US')} are listed.</li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
