import { secureStorageFix } from '../../shared/platform-copy';
import { useStore } from '../state/store';
import { Alert } from './ui';

/** Says plainly when this build can't detect, test or deploy, or can't keep secrets. */
export function EngineBanner() {
  const { info } = useStore();
  const engine = info.data?.engine;
  const storage = info.data?.storage;
  const engineOff = !!engine && !engine.wired;
  const storageOff = !!storage && !storage.available;
  if (!engineOff && !storageOff) return null;
  return (
    <div className="mb-6 space-y-3">
      {engineOff && (
        <Alert tone="danger" title="Publishing is turned off in this build" role="status">
          The deployment engine isn't connected, so Shipcove can't detect Studio sites, test a connection, publish or roll back yet. Nothing will be uploaded
          or changed.{engine.reason ? ` ${engine.reason}` : ''}
        </Alert>
      )}
      {storageOff && (
        <Alert tone="warning" title="Secure storage isn't available">
          Secrets for target hosts can't be saved on this computer because the operating system's secure storage isn't available
          {storage.backend ? (
            <>
              {' '}
              (backend: <code className="font-mono text-small">{storage.backend}</code>)
            </>
          ) : null}
          .{secureStorageFix(info.data?.platform) ? ` ${secureStorageFix(info.data?.platform)}` : ''}
        </Alert>
      )}
    </div>
  );
}
