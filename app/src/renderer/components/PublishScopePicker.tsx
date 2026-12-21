import { useId, type KeyboardEvent } from 'react';
import { Database, FolderOpen, Layers, type LucideIcon } from 'lucide-react';
import { FILES_ONLY_MIN_RECEIVER, receiverCanPublishFilesOnly, type PublishScope } from '../../shared/types';

const CHOICES: { id: PublishScope; label: string; help: string; icon: LucideIcon }[] = [
  { id: 'full', label: 'Everything', help: 'Files and database', icon: Layers },
  { id: 'files', label: 'Files only', help: 'Themes, plugins, uploads', icon: FolderOpen },
  { id: 'database', label: 'Database only', help: 'Posts, pages, settings', icon: Database },
];

/**
 * "What to publish" in the confirm dialog: everything, only the wp-content
 * files (the live database stays as it is), or only the database (the live
 * files stay as they are). Files only needs Receiver 1.3.0 on the live site.
 */
export function PublishScopePicker({
  value,
  onChange,
  pluginVersion,
  disabled,
}: {
  value: PublishScope;
  onChange: (scope: PublishScope) => void;
  /** The Receiver version the last connection test saw, if any. */
  pluginVersion: string | undefined;
  disabled: boolean;
}) {
  const labelId = useId();
  const filesOnly = receiverCanPublishFilesOnly(pluginVersion);
  const usable = CHOICES.filter((c) => c.id !== 'files' || filesOnly);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, id: PublishScope) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const index = usable.findIndex((c) => c.id === id);
    const next = usable[(index + step + usable.length) % usable.length]!;
    onChange(next.id);
    (e.currentTarget.parentElement?.querySelector(`[data-scope="${next.id}"]`) as HTMLElement | null)?.focus();
  };
  return (
    <section className="mt-5">
      <p id={labelId} className="text-body font-semibold text-ink">
        What to publish
      </p>
      <div role="radiogroup" aria-labelledby={labelId} className="mt-2 grid grid-cols-3 gap-2">
        {CHOICES.map((c) => {
          const on = c.id === value;
          const off = disabled || (c.id === 'files' && !filesOnly);
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              data-scope={c.id}
              aria-checked={on}
              aria-label={c.label}
              aria-description={c.help}
              disabled={off}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(c.id)}
              onKeyDown={(e) => onKey(e, c.id)}
              className={`flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 ${
                on ? 'bg-primary-tint ring-2 ring-primary' : 'ring-1 ring-line hover:ring-ink-4'
              }`}
            >
              <c.icon size={16} className={`mt-0.5 shrink-0 ${on ? 'text-primary-ink' : 'text-ink-2'}`} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-body font-medium text-ink">{c.label}</span>
                <span className="block text-caption text-ink-2">{c.help}</span>
              </span>
            </button>
          );
        })}
      </div>
      {!filesOnly && (
        <p className="mt-1.5 text-caption text-ink-3">
          Files only needs Shipcove Receiver {FILES_ONLY_MIN_RECEIVER} or newer on the live site; it has {pluginVersion}.
        </p>
      )}
    </section>
  );
}
