import { useStore } from '../state/store';

export function EngineStatusPill() {
  const { info } = useStore();
  if (info.error) return <p className="text-caption text-danger-ink">App info unavailable</p>;
  const engine = info.data?.engine;
  if (!engine) return <p className="text-caption text-ink-3">Checking engine…</p>;
  return (
    <p className={`flex items-center gap-2 text-caption ${engine.wired ? 'text-ink-2' : 'text-danger-ink'}`} title={engine.version ? `Engine ${engine.version}` : undefined}>
      <span className={`h-2 w-2 rounded-full ${engine.wired ? 'bg-success' : 'bg-danger'}`} aria-hidden="true" />
      {engine.wired ? 'Engine connected' : 'Engine not connected'}
    </p>
  );
}
