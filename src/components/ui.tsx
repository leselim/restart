import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import type { Workspace, Importance, TopicStatus, Understanding } from '../lib/types';
import { IconAlert, IconCheckCircle, IconClose, IconKebab } from './icons';

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

// ---------- Button ----------

type Variant = 'primary' | 'accent' | 'outline' | 'ghost' | 'danger' | 'danger-ghost' | 'default';
export function Button({ variant = 'default', size, block, className, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'lg'; block?: boolean }) {
  return <button type={type} className={cx('btn', variant !== 'default' && `btn--${variant}`, size && `btn--${size}`, block && 'btn--block', className)} {...rest} />;
}

export function IconButton({ label, className, size, tone, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: 'sm'; tone?: 'plain' | 'on-tint' }) {
  return (
    <button type="button" aria-label={label} title={label} className={cx('icon-btn', size && `icon-btn--${size}`, tone && `icon-btn--${tone}`, className)} {...rest}>
      {children}
    </button>
  );
}

// ---------- Dialog (native <dialog>: focus trap, Escape and top layer for free) ----------

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size,
  initialFocus,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'wide' | 'narrow';
  initialFocus?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      d.showModal();
      requestAnimationFrame(() => {
        const target = initialFocus ? d.querySelector<HTMLElement>(initialFocus) : d.querySelector<HTMLElement>('[data-autofocus], input:not([type=hidden]), textarea, select');
        target?.focus();
      });
    } else if (!open && d.open) {
      d.close();
      returnFocus.current?.focus?.();
    }
  }, [open, initialFocus]);

  useEffect(() => () => ref.current?.close(), []);

  return (
    <dialog
      ref={ref}
      className={cx('dialog', size && `dialog--${size}`)}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // backdrop click
      }}
    >
      {open && (
        <>
          <div className="dialog__head">
            <div className="grow">
              <h2 id={titleId}>{title}</h2>
              {description && (
                <p id={descId} className="dialog__desc">
                  {description}
                </p>
              )}
            </div>
            <IconButton label="Close" size="sm" tone="plain" onClick={onClose}>
              <IconClose />
            </IconButton>
          </div>
          {children && <div className="dialog__body">{children}</div>}
          {footer && <div className="dialog__foot">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

// ---------- Menu (button + list with arrow-key navigation) ----------

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
}

export function Menu({ label, items, trigger, triggerClassName, align = 'right', direction = 'down', tone }: { label: string; items: MenuItem[]; trigger?: ReactNode; triggerClassName?: string; align?: 'left' | 'right'; direction?: 'up' | 'down'; tone?: 'plain' | 'on-tint' }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const first = wrap.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)');
    first?.focus();
    const onDoc = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    const els = Array.from(wrap.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? []);
    const idx = els.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      els[(idx + 1) % els.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      els[(idx - 1 + els.length) % els.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      els[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      els[els.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="menu-wrap" ref={wrap} onKeyDown={onKey}>
      <button
        ref={btn}
        type="button"
        className={trigger ? triggerClassName ?? 'btn btn--outline btn--sm' : cx('icon-btn icon-btn--sm', tone && `icon-btn--${tone}`, !tone && 'icon-btn--plain')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={trigger ? undefined : label}
        title={trigger ? undefined : label}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger ?? <IconKebab />}
      </button>
      {open && (
        <div className={cx('menu', align === 'left' && 'menu--left', direction === 'up' && 'menu--up')} role="menu" id={menuId} aria-label={label}>
          {items.map((it, i) => (
            <div key={i}>
              {it.separatorBefore && <div className="menu__sep" role="separator" />}
              <button
                type="button"
                role="menuitem"
                className={cx('menu__item', it.danger && 'menu__item--danger')}
                disabled={it.disabled}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                  it.onSelect();
                }}
              >
                {it.icon}
                {it.label}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Fields ----------

export function Field({ label, hint, error, optional, children, htmlFor, className }: { label: ReactNode; hint?: ReactNode; error?: string; optional?: boolean; children: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cx('field', className)}>
      <label className="field__label" htmlFor={htmlFor}>
        {label}
        {optional && <span className="field__optional"> (optional)</span>}
      </label>
      {children}
      {hint && !error && <span className="field__hint">{hint}</span>}
      {error && (
        <span className="field__error" role="alert">
          <IconAlert aria-hidden="true" /> {error}
        </span>
      )}
    </div>
  );
}

export function Segmented<T extends string>({ name, value, options, onChange, label, block }: { name: string; value: T; options: Array<{ value: T; label: ReactNode }>; onChange: (v: T) => void; label: string; block?: boolean }) {
  return (
    <div className={cx('segmented', block && 'segmented--block')} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

// ---------- Display ----------

export function Progress({ value, label, tone }: { value: number; label: string; tone?: 'on-tint' | 'good' }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className={cx('progress', tone && `progress--${tone}`)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, children, action, center }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; center?: boolean }) {
  return (
    <div className={cx('empty', center && 'empty--center')}>
      {icon && <div className="empty__icon">{icon}</div>}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export const STATUS_LABEL: Record<TopicStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  needs_review: 'Needs review',
  completed: 'Completed',
};

export function StatusBadge({ status }: { status: TopicStatus }) {
  const tone = status === 'completed' ? 'good' : status === 'needs_review' ? 'warn' : status === 'in_progress' ? 'info' : '';
  return (
    <span className={cx('badge', tone && `badge--${tone}`)}>
      <span className="badge__dot" aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export const UNDERSTANDING_LABEL: Record<Understanding, string> = {
  unrated: 'Not rated',
  shaky: 'Shaky',
  partial: 'Partly clear',
  solid: 'Solid',
};

export function UnderstandingMeter({ value }: { value: Understanding }) {
  const level = { unrated: 0, shaky: 1, partial: 2, solid: 3 }[value];
  return (
    <span className="understanding" title={`Understanding: ${UNDERSTANDING_LABEL[value]}`}>
      <span className="understanding__bars" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span key={i} className={cx('understanding__bar', i <= level && `is-on lvl-${level}`)} />
        ))}
      </span>
      <span className="understanding__label">{UNDERSTANDING_LABEL[value]}</span>
    </span>
  );
}

export const IMPORTANCE_LABEL: Record<Importance, string> = { high: 'High', medium: 'Medium', low: 'Low' };

/** The short mark on a tile: the code when there is one, otherwise initials from the name. */
export function tileText(workspace: Pick<Workspace, 'code' | 'title'> | undefined): string {
  if (!workspace) return 'R';
  if (workspace.code) return workspace.code.slice(0, 3);
  const words = workspace.title.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'R';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}

export function WorkspaceTile({ workspace, size, dark }: { workspace: Pick<Workspace, 'code' | 'title'> | undefined; size?: 'sm' | 'lg'; dark?: boolean }) {
  return (
    <span className={cx('tile', size && `tile--${size}`, dark && 'tile--dark')} aria-hidden="true">
      {tileText(workspace)}
    </span>
  );
}

// ---------- Toasts ----------

interface ToastMsg {
  id: number;
  text: string;
  tone: 'ok' | 'error';
  action?: { label: string; run: () => void };
}

interface ToastApi {
  show: (text: string, opts?: { tone?: 'ok' | 'error'; action?: { label: string; run: () => void } }) => void;
}

const ToastContext = createContext<ToastApi>({ show: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastMsg[]>([]);
  const seq = useRef(0);
  const show = useCallback<ToastApi['show']>((text, opts = {}) => {
    const id = ++seq.current;
    setItems((xs) => [...xs.slice(-2), { id, text, tone: opts.tone ?? 'ok', action: opts.action }]);
    window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), opts.action ? 7000 : 3800);
  }, []);
  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className="toasts" role="status" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div key={t.id} className={cx('toast', t.tone === 'error' && 'toast--error')}>
            <span className="toast__icon" aria-hidden="true">
              {t.tone === 'error' ? <IconAlert /> : <IconCheckCircle />}
            </span>
            <span className="grow">{t.text}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run();
                  setItems((xs) => xs.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

// ---------- Confirm ----------

interface ConfirmOpts {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}

const ConfirmContext = createContext<(opts: ConfirmOpts) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((opts: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...opts, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <Dialog
        open={!!state}
        onClose={() => close(false)}
        title={state?.title ?? ''}
        size="narrow"
        initialFocus="[data-confirm-cancel]"
        footer={
          <>
            <Button variant="outline" data-confirm-cancel onClick={() => close(false)}>
              Cancel
            </Button>
            <Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
              {state?.confirmLabel ?? 'Confirm'}
            </Button>
          </>
        }
      >
        {state?.body && <div className="muted">{state.body}</div>}
      </Dialog>
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmContext);
