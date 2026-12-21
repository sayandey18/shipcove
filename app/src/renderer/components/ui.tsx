import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { Check, CircleAlert, Copy, ExternalLink, Eye, EyeOff, Info, LoaderCircle, RefreshCw, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { copyText } from '../clipboard';
import { troubleshootingUrl } from '../../shared/troubleshooting';
import type { AppErrorPayload } from '../../shared/types';
import { BUTTON_SIZES, type Size } from './button-sizes';

/* ------------------------------------------------------------------ buttons */

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'link';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-primary text-on-primary hover:bg-primary-hover disabled:bg-surface-2 disabled:text-ink-4 disabled:ring-1 disabled:ring-inset disabled:ring-line',
  secondary:
    'bg-surface text-ink ring-1 ring-inset ring-line hover:bg-surface-2 disabled:bg-surface-2 disabled:text-ink-4',
  danger: 'bg-danger text-white hover:bg-danger-hover disabled:bg-surface-2 disabled:text-ink-4 dark:text-canvas',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink disabled:text-ink-4 disabled:hover:bg-transparent',
  link: 'text-primary hover:text-primary-hover hover:underline disabled:text-ink-4 !px-0 !h-auto',
};


export function Button({
  variant = 'secondary',
  size = 'md',
  busy,
  icon: Icon,
  iconRight: IconRight,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; busy?: boolean; icon?: LucideIcon; iconRight?: LucideIcon }) {
  const iconSize = size === 'lg' ? 18 : 16;
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      className={`inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed ${BUTTON_SIZES[size]} ${VARIANTS[variant]} ${className}`}
    >
      {busy ? <Spinner size={iconSize} /> : Icon && <Icon size={iconSize} aria-hidden="true" />}
      {children}
      {IconRight && <IconRight size={size === 'lg' ? 18 : 14} aria-hidden="true" />}
    </button>
  );
}

/** A square button with only an icon. `label` is its accessible name and tooltip. */
export function IconButton({
  icon: Icon,
  label,
  size = 28,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; size?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center rounded-md text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-ink-4 ${className}`}
    >
      <Icon size={Math.round(size * 0.55)} aria-hidden="true" />
    </button>
  );
}

export function Spinner({ size = 16, className = '' }: { size?: number; className?: string }) {
  return <LoaderCircle size={size} className={`animate-spin ${className}`} aria-hidden="true" />;
}

/* ------------------------------------------------------------------ layout */

export function Card({ children, className = '', as: Tag = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'li' }) {
  return <Tag className={`rounded-lg border border-line bg-surface shadow-card ${className}`}>{children}</Tag>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5">
      <div className="flex min-h-8 items-center justify-between gap-6">
        <h1 className="text-h2 font-semibold text-ink">{title}</h1>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {description && <p className="mt-1 max-w-[880px] text-body text-ink-2">{description}</p>}
    </div>
  );
}

/** A small square holding an icon, as in the design's list rows and headers. */
export function IconTile({ icon: Icon, tone = 'neutral', size = 40, className = '' }: { icon: LucideIcon; tone?: Tone | 'primary'; size?: number; className?: string }) {
  return (
    <span
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg ${TILE_TONES[tone]} ${className}`}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.5)} />
    </span>
  );
}

const TILE_TONES: Record<Tone | 'primary', string> = {
  neutral: 'bg-surface-2 text-ink-2',
  good: 'bg-success-tint text-success',
  bad: 'bg-danger-tint text-danger',
  warn: 'bg-warning-tint text-warning',
  info: 'bg-info-tint text-info',
  primary: 'bg-primary-tint text-primary',
};

/* ------------------------------------------------------------------ badges */

export type Tone = 'neutral' | 'good' | 'bad' | 'warn' | 'info';

const BADGE_TONES: Record<Tone | 'primary', string> = {
  neutral: 'bg-surface-2 text-ink-2',
  good: 'bg-success-tint text-success-ink',
  bad: 'bg-danger-tint text-danger-ink',
  warn: 'bg-warning-tint text-warning-ink',
  info: 'bg-info-tint text-info-ink',
  primary: 'bg-primary-tint text-primary-ink',
};

const DOT_TONES: Record<Tone | 'primary', string> = {
  neutral: 'bg-ink-4',
  good: 'bg-success',
  bad: 'bg-danger',
  warn: 'bg-warning',
  info: 'bg-info',
  primary: 'bg-primary',
};

export function Badge({ tone = 'neutral', dot, outline, children }: { tone?: Tone | 'primary'; dot?: boolean; outline?: boolean; children: ReactNode }) {
  const look = outline ? `bg-transparent ring-1 ring-inset ${OUTLINE_TONES[tone]}` : BADGE_TONES[tone];
  return (
    <span className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 text-caption font-medium whitespace-nowrap ${look}`}>
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${DOT_TONES[tone]}`} aria-hidden="true" />}
      {children}
    </span>
  );
}

const OUTLINE_TONES: Record<Tone | 'primary', string> = {
  neutral: 'ring-line text-ink-2',
  good: 'ring-success text-success-ink',
  bad: 'ring-danger text-danger-ink',
  warn: 'ring-warning text-warning-ink',
  info: 'ring-info text-info-ink',
  primary: 'ring-primary text-primary-ink',
};

/** An error code, shown the way the design does: small mono capitals in a box. */
export function CodeChip({ code, tone = 'bad' }: { code: string; tone?: 'bad' | 'neutral' }) {
  const look = tone === 'bad' ? 'border-danger-line bg-danger-tint text-danger-ink dark:bg-surface-2' : 'border-line bg-surface-2 text-ink-2';
  return <span className={`inline-flex h-7 shrink-0 items-center rounded-md border px-2 font-mono text-[11px] leading-4 tracking-wide ${look}`}>{code}</span>;
}

/* ------------------------------------------------------------------ alerts */

type AlertTone = 'danger' | 'warning' | 'info' | 'success';

const ALERT: Record<AlertTone, { box: string; title: string; body: string; icon: LucideIcon; iconCls: string }> = {
  danger: { box: 'border-danger-line bg-danger-tint', title: 'text-danger-ink', body: 'text-danger-ink', icon: CircleAlert, iconCls: 'text-danger' },
  warning: { box: 'border-warning-line bg-warning-tint', title: 'text-warning-ink', body: 'text-ink-2', icon: TriangleAlert, iconCls: 'text-warning-ink' },
  info: { box: 'border-info-line bg-info-tint', title: 'text-ink', body: 'text-info-ink', icon: Info, iconCls: 'text-info-ink' },
  success: { box: 'border-success-line bg-success-tint', title: 'text-success-ink', body: 'text-success-ink', icon: Check, iconCls: 'text-success' },
};

export function Alert({
  tone,
  title,
  children,
  actions,
  code,
  icon,
  role,
  className = '',
}: {
  tone: AlertTone;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  code?: string;
  icon?: LucideIcon;
  role?: 'alert' | 'status';
  className?: string;
}) {
  const t = ALERT[tone];
  const Icon = icon ?? t.icon;
  return (
    <div role={role ?? (tone === 'danger' ? 'alert' : 'status')} className={`flex gap-3 rounded-lg border px-4 py-3.5 ${t.box} ${className}`}>
      <Icon size={18} className={`mt-px shrink-0 ${t.iconCls}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className={`text-body font-semibold ${t.title}`}>{title}</p>
        {children && <div className={`mt-1 text-small ${t.body}`}>{children}</div>}
      </div>
      {code && <CodeChip code={code} />}
      {actions && <div className="flex shrink-0 items-start gap-2">{actions}</div>}
    </div>
  );
}

export function ErrorBox({ error, title }: { error: AppErrorPayload; title?: string }) {
  const help = troubleshootingUrl(error.code);
  return (
    <Alert tone="danger" title={title ?? error.message} code={error.code}>
      {title && <p>{error.message}</p>}
      {error.hint && <p>{error.hint}</p>}
      {help && <FixLink url={help} className="mt-1" />}
    </Alert>
  );
}

/**
 * "How to fix this": the error's section of the troubleshooting guide, opened in
 * the browser (main opens https links outside the app, see main/security.ts).
 */
export function FixLink({ url, className = '' }: { url: string; className?: string }) {
  return (
    <Button variant="link" size="sm" iconRight={ExternalLink} className={className} onClick={() => window.open(url, '_blank', 'noopener')}>
      How to fix this
    </Button>
  );
}

/** A one-paragraph coloured note with an icon, as in the confirm dialogs. */
export function Callout({ tone, children, title }: { tone: AlertTone; children: ReactNode; title?: ReactNode }) {
  const t = ALERT[tone];
  const Icon = t.icon;
  const text = tone === 'warning' ? 'text-warning-ink' : t.body;
  return (
    <div role={tone === 'danger' ? 'alert' : undefined} className={`flex gap-3 rounded-lg border px-4 py-3 text-body ${t.box}`}>
      <Icon size={18} className={`mt-px shrink-0 ${t.iconCls}`} aria-hidden="true" />
      <div className={text}>
        {title && <p className="font-semibold">{title}</p>}
        <div className={title ? 'mt-1' : ''}>{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ empty states */

export function EmptyState({
  icon,
  title,
  children,
  actions,
  square,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  /** The design draws some empty states with a rounded square instead of a circle. */
  square?: boolean;
}) {
  return (
    <Card className={`flex flex-col items-center px-8 text-center ${square ? 'py-[68px]' : 'py-10'}`}>
      <IconTile icon={icon} size={square ? 64 : 56} tone="primary" className={square ? '!rounded-xl' : '!rounded-full'} />
      <p className="mt-4 text-h2 font-semibold text-ink">{title}</p>
      {children && <div className="mt-1.5 max-w-md text-body text-ink-2">{children}</div>}
      {actions && <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{actions}</div>}
    </Card>
  );
}

export function Skeleton({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return <span style={style} className={`block animate-shimmer rounded-md bg-surface-2 ${className}`} aria-hidden="true" />;
}

/* ------------------------------------------------------------------ form fields */

const INPUT_BASE =
  'block h-10 w-full rounded-lg border bg-surface px-3 text-body text-ink placeholder:text-ink-4 focus:outline-2 focus:-outline-offset-1 disabled:bg-surface-2 disabled:text-ink-4';

/** The spinning "still loading" line under a list of skeleton rows. */
export function LoadingStatus({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center justify-center gap-2 border-t border-line py-3.5 text-body text-ink-2">
      <RefreshCw size={16} className="animate-spin text-ink-3 motion-reduce:animate-none" aria-hidden="true" /> {children}
    </p>
  );
}

export function Field({
  label,
  error,
  help,
  icon: Icon,
  trailing,
  mono,
  invalid,
  describedBy,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  help?: ReactNode;
  icon?: LucideIcon;
  trailing?: ReactNode;
  mono?: boolean;
  /** Marks the field invalid when its error is shown somewhere else (describedBy names it). */
  invalid?: boolean;
  describedBy?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-body font-medium text-ink">
        {label}
      </label>
      <div className="relative mt-1.5">
        {Icon && <Icon size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" aria-hidden="true" />}
        <input
          id={id}
          {...input}
          aria-invalid={!!error || !!invalid}
          aria-describedby={[describedBy, error || help ? `${id}-desc` : ''].filter(Boolean).join(' ') || undefined}
          className={`${INPUT_BASE} ${Icon ? 'pl-9' : ''} ${trailing ? 'pr-11' : ''} ${mono ? 'font-mono text-small' : ''} ${
            error || invalid ? 'border-danger focus:outline-danger' : 'border-line focus:outline-primary'
          }`}
        />
        {trailing && <div className="absolute inset-y-0 right-1.5 flex items-center">{trailing}</div>}
      </div>
      {(error || help) && (
        <p id={`${id}-desc`} className={`mt-1 flex items-start gap-1.5 text-caption ${error ? 'text-danger-ink' : 'text-ink-3'}`}>
          {error && <CircleAlert size={13} className="mt-px shrink-0" aria-hidden="true" />}
          <span>{error ?? help}</span>
        </p>
      )}
    </div>
  );
}

/** A multi-line text box: label, help text and error, like Field. Monospace for rules and paths. */
export function TextArea({
  label,
  error,
  help,
  mono,
  ...area
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string; help?: ReactNode; mono?: boolean }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-body font-medium text-ink">
        {label}
      </label>
      <textarea
        id={id}
        {...area}
        aria-invalid={!!error}
        aria-describedby={error || help ? `${id}-desc` : undefined}
        className={`mt-1.5 block w-full resize-y rounded-lg border bg-surface px-3 py-2 text-body text-ink placeholder:text-ink-4 focus:outline-2 focus:-outline-offset-1 ${
          mono ? 'font-mono text-small' : ''
        } ${error ? 'border-danger focus:outline-danger' : 'border-line focus:outline-primary'}`}
      />
      {(error || help) && (
        <div id={`${id}-desc`} className={`mt-1 flex items-start gap-1.5 text-caption ${error ? 'text-danger-ink' : 'text-ink-3'}`}>
          {error && <CircleAlert size={13} className="mt-px shrink-0" aria-hidden="true" />}
          <div>{error ?? help}</div>
        </div>
      )}
    </div>
  );
}

/** A password field with a show/hide eye. */
export function SecretField(props: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; help?: ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      {...props}
      type={shown ? 'text' : 'password'}
      autoComplete="off"
      spellCheck={false}
      mono={shown}
      trailing={<IconButton icon={shown ? EyeOff : Eye} label={shown ? 'Hide secret' : 'Show secret'} size={32} onClick={() => setShown((v) => !v)} />}
    />
  );
}

/** An on/off switch. Screen readers hear it as a switch with the given label. */
export function Switch({
  checked,
  onChange,
  label,
  labelledBy,
  disabled,
  size = 'md',
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
}) {
  const dims = size === 'sm' ? 'h-[18px] w-[30px]' : 'h-6 w-10';
  const knob = size === 'sm' ? 'h-3.5 w-3.5' : 'h-5 w-5';
  const shift = size === 'sm' ? 'translate-x-3' : 'translate-x-4';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 ${dims} ${
        checked ? 'bg-primary' : 'bg-ink-4/60'
      }`}
    >
      <span className={`rounded-full bg-white shadow-sm transition-transform ${knob} ${checked ? shift : 'translate-x-0'}`} />
    </button>
  );
}

/** Text with a separating line on each side, as in "or enter the details". */
export function Divider({ children }: { children?: ReactNode }) {
  if (!children) return <hr className="border-line" />;
  return (
    <div className="flex items-center gap-3 text-caption text-ink-3">
      <span className="h-px flex-1 bg-line" />
      {children}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** A read-only id with a Copy button, as on the Published card. */
export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <div className="min-w-0">
      <p className="text-small font-medium text-ink-2">{label}</p>
      <div className="mt-1.5 flex h-10 items-center gap-2 rounded-lg border border-line bg-surface-2 pr-1 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono text-small text-ink" title={value}>
          {value}
        </span>
        <Button
          size="sm"
          icon={copied ? Check : Copy}
          aria-label={`Copy ${label}`}
          onClick={() => void copyText(value).then((ok) => setCopied(ok))}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}

/** Shows `tip` under its child on hover or keyboard focus (works on disabled buttons too). */
export function Tooltip({ tip, children, align = 'center' }: { tip: ReactNode; children: ReactNode; align?: 'center' | 'end' }) {
  const id = useId();
  if (!tip) return <>{children}</>;
  return (
    <span className="group/tip relative inline-flex" aria-describedby={id}>
      {children}
      <span
        id={id}
        role="tooltip"
        className={`pointer-events-none invisible absolute top-full z-40 mt-1.5 w-max max-w-[440px] rounded-md bg-tooltip px-2 py-1 text-caption font-medium text-white opacity-0 shadow-pop transition-opacity group-focus-within/tip:visible group-focus-within/tip:opacity-100 group-hover/tip:visible group-hover/tip:opacity-100 ${
          align === 'end' ? 'right-0' : 'left-1/2 -translate-x-1/2'
        }`}
      >
        {tip}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ dialogs */

export function Modal({
  title,
  onClose,
  children,
  footer,
  icon,
  closeButton = false,
  width = 'max-w-[560px]',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  icon?: { icon: LucideIcon; tone: Tone | 'primary' };
  closeButton?: boolean;
  width?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const el = ref.current;
    el?.querySelector<HTMLElement>('input, textarea, button:not([data-close])')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && el) {
        const items = [...el.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]')].filter((x) => !x.hasAttribute('disabled'));
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-6">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-full w-full animate-pop flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-pop ${width}`}
      >
        <div className="flex items-start gap-4 px-6 pt-6">
          {icon && <IconTile icon={icon.icon} tone={icon.tone} size={44} className="rounded-lg" />}
          <h2 id={titleId} className={`flex-1 text-h2 font-semibold text-ink ${icon ? 'pt-2.5' : 'pt-1'}`}>
            {title}
          </h2>
          {closeButton && <IconButton icon={X} label="Close" size={32} onClick={onClose} data-close className="-mt-0.5 -mr-2" />}
        </div>
        <div className={`overflow-y-auto px-6 pt-4 pb-6 text-body text-ink-2`}>{children}</div>
        <div className="flex items-center justify-end gap-3 border-t border-line px-6 py-4">{footer}</div>
      </div>
    </div>
  );
}

/** The grey summary box in the confirm dialogs: label over value, two columns. */
export function KeyValue({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg bg-surface-2 p-4">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-small text-ink-2">{k}</dt>
          <dd className="mt-1 min-w-0 break-words text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ popovers */

/** Closes `onClose` on a click outside `ref` or on Escape. */
export function useDismiss(open: boolean, ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, ref, onClose]);
}

export interface PickItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  /** Accessible name of the option; defaults to the title. */
  name?: string;
}

/**
 * A dropdown list of choices under a trigger button, as in the Publish
 * screen's "Change" menus and the History target picker.
 */
export function PickMenu({
  trigger,
  items,
  selectedId,
  onPick,
  footer,
  label,
  align = 'end',
  width = 312,
}: {
  trigger: (props: { open: boolean; toggle: () => void; id: string }) => ReactNode;
  items: PickItem[];
  selectedId: string | null;
  onPick: (id: string) => void;
  footer?: (close: () => void) => ReactNode;
  label: string;
  align?: 'start' | 'end';
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = () => setOpen(false);
  useDismiss(open, ref, close);
  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLElement>('[aria-selected="true"], [role="option"]')?.focus();
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const options = [...(ref.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const i = options.indexOf(document.activeElement as HTMLElement);
    const next = options[(i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length];
    next?.focus();
  };

  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((v) => !v), id })}
      {open && (
        <div
          className={`absolute top-full z-30 mt-1.5 animate-pop rounded-lg border border-line bg-surface p-1.5 shadow-pop ${align === 'end' ? 'right-0' : 'left-0'}`}
          style={{ width }}
        >
          <div role="listbox" aria-label={label} id={id} onKeyDown={onKeyDown}>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={item.id === selectedId}
                aria-label={item.name ?? item.title}
                onClick={() => {
                  onPick(item.id);
                  close();
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left focus:outline-none focus-visible:bg-surface-2 ${
                  item.id === selectedId ? 'bg-primary-tint' : 'hover:bg-surface-2'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold text-ink">{item.title}</span>
                  {item.subtitle && <span className="block truncate text-caption text-ink-2">{item.subtitle}</span>}
                </span>
                {item.badge}
              </button>
            ))}
          </div>
          {footer && <div className="mt-1.5 border-t border-line pt-1.5">{footer(close)}</div>}
        </div>
      )}
    </div>
  );
}
