import { useId } from 'react';
import { Switch } from './ui';
import { KEEP_DATA_MIN_RECEIVER, KEEP_GROUP_INFO, receiverCanKeepData, type KeepGroupId } from '../../shared/types';

/**
 * "Also keep from the live site" in the confirm dialog: one switch per kind of
 * live data this site has (comments, WooCommerce orders, form entries). Shown
 * only when there is something to keep.
 */
export function KeepLiveData({
  available,
  chosen,
  onChange,
  preserveUsers,
  pluginVersion,
  disabled,
}: {
  available: readonly KeepGroupId[];
  chosen: readonly KeepGroupId[];
  onChange: (next: KeepGroupId[]) => void;
  preserveUsers: boolean;
  /** The Receiver version the last connection test saw, if any. */
  pluginVersion: string | undefined;
  disabled: boolean;
}) {
  const headingId = useId();
  if (available.length === 0) return null;
  const supported = receiverCanKeepData(pluginVersion);
  return (
    <section aria-labelledby={headingId} className="mt-5">
      <p id={headingId} className="text-body font-semibold text-ink">
        Also keep from the live site
      </p>
      <p className="mt-1 text-body text-ink-2">
        {supported
          ? "What people added on the live site stays as it is. The Studio site's own rows of that kind are left out."
          : `Needs Shipcove Receiver ${KEEP_DATA_MIN_RECEIVER} or newer on the live site; it has ${pluginVersion}. Update the plugin, then test the connection again.`}
      </p>
      <ul className="mt-2">
        {available.map((g) => {
          const info = KEEP_GROUP_INFO[g];
          const blockedByUsers = info.needsUsers && !preserveUsers;
          return (
            <KeepRow
              key={g}
              label={info.label}
              help={blockedByUsers ? `${info.help.replace(/ Needs.*$/, '')} Turn on "Keep production's user accounts" first.` : info.help}
              checked={chosen.includes(g) && !blockedByUsers}
              disabled={disabled || !supported || blockedByUsers}
              onChange={(on) => onChange(on ? [...chosen.filter((x) => x !== g), g] : chosen.filter((x) => x !== g))}
            />
          );
        })}
      </ul>
    </section>
  );
}

function KeepRow({ label, help, checked, disabled, onChange }: { label: string; help: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <li className="flex items-start gap-6 border-t border-line py-2.5 first:border-t-0">
      <div className="flex-1">
        <p id={id} className="text-body font-medium text-ink">
          {label}
        </p>
        <p className="mt-0.5 text-small text-ink-2">{help}</p>
      </div>
      <Switch checked={checked} onChange={onChange} labelledBy={id} disabled={disabled} size="sm" />
    </li>
  );
}
