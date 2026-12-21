import { useEffect, useState } from 'react';
import { EyeOff } from 'lucide-react';
import { call, errorPayload, getApi } from '../api';
import { Button, ErrorBox, Modal, Skeleton, TextArea } from './ui';
import { MAX_EXCLUDE_RULES, parseExcludeRules } from '../../shared/exclusions';
import type { AppErrorPayload, StudioSite } from '../../shared/types';

/**
 * Edits a Studio site's "Don't publish" list: files and folders in wp-content
 * that a publish leaves out, one rule per line (gitignore syntax, relative to
 * wp-content). The list is kept on this computer and adds to the site's own
 * .deployignore file.
 */
export function ExcludeRulesDialog({ site, onClose, onSaved }: { site: StudioSite; onClose: () => void; onSaved?: (rules: string[]) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<AppErrorPayload | null>(null);
  const [saveError, setSaveError] = useState<AppErrorPayload | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    call(getApi().excludeRules(site.id)).then(
      (rules) => !cancelled && setText(rules.join('\n')),
      (e) => !cancelled && setLoadError(errorPayload(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [site.id]);

  const parsed = parseExcludeRules(text ?? '');
  const problem = parsed.problems[0];

  const save = async () => {
    if (text === null || problem) return;
    setBusy(true);
    setSaveError(null);
    try {
      const saved = await call(getApi().setExcludeRules(site.id, parsed.rules));
      onSaved?.(saved);
      onClose();
    } catch (e) {
      setSaveError(errorPayload(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Don't publish from ${site.name}`}
      icon={{ icon: EyeOff, tone: 'primary' }}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-close>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} busy={busy} disabled={text === null || !!problem}>
            Save list
          </Button>
        </>
      }
    >
      <p>
        Files and folders on this list stay on this computer when you publish. Write one per line, from inside wp-content, the way a
        .gitignore file does.
      </p>
      <ul className="mt-2 space-y-1 text-small text-ink-2">
        <li>
          <span className="font-mono text-ink">uploads/backups/</span> leaves out one folder.
        </li>
        <li>
          <span className="font-mono text-ink">*.psd</span> leaves out every file of that kind, in any folder.
        </li>
        <li>
          <span className="font-mono text-ink">uploads/</span> leaves out a whole folder, so the live site keeps its own copy of it.
        </li>
      </ul>
      <div className="mt-4">
        {loadError ? (
          <ErrorBox error={loadError} title="Couldn't read the list" />
        ) : text === null ? (
          <div role="status" aria-label="Loading the list">
            <Skeleton className="h-28 w-full rounded-lg" />
          </div>
        ) : (
          <TextArea
            label="Don't publish"
            mono
            rows={7}
            spellCheck={false}
            placeholder={'uploads/backups/\n*.psd'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            error={problem}
            help={
              <>
                A file left out this way is removed from the live site when its folder is replaced, unless the whole folder is on the list.
                Up to {MAX_EXCLUDE_RULES} rules. Lines starting with # are notes.
              </>
            }
          />
        )}
      </div>
      {saveError && (
        <div className="mt-3">
          <ErrorBox error={saveError} title="Couldn't save the list" />
        </div>
      )}
    </Modal>
  );
}
