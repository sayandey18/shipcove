import { useStore } from '../state/store';

export function EngineStatusPill() {
  const { info } = useStore();
  if (info.error) return <p className="text-red-600">App info unavailable</p>;
  const engine = info.data?.engine;
  if (!engine) return <p>Checking engine…</p>;
  return (
    <p className="flex items-center gap-2">
      <span className={`h-2 w-2 rounded-full ${engine.wired ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
      {engine.wired ? `Engine ${engine.version ?? 'connected'}` : 'Engine not connected'}
    </p>
  );
}
