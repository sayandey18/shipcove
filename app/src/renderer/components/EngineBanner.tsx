import { useStore } from '../state/store';
import { Notice } from './ui';

/** Says plainly when this build can't detect, test or deploy. */
export function EngineBanner() {
  const { info } = useStore();
  const engine = info.data?.engine;
  const storage = info.data?.storage;
  return (
    <div className="space-y-3">
      {engine && !engine.wired && (
        <Notice title="Publishing is turned off in this build">
          The deployment engine isn't connected, so WPShip can't detect Studio sites, test a connection, publish or roll back yet.
          Nothing will be uploaded or changed. {engine.reason}
        </Notice>
      )}
      {storage && !storage.available && (
        <Notice title="Secure storage isn't available">
          Plesk secrets can't be saved on this computer because the operating system's secure storage isn't available
          {storage.backend ? ` (backend: ${storage.backend})` : ''}.
        </Notice>
      )}
    </div>
  );
}
