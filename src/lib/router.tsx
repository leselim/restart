// A small hash router. Hash URLs work everywhere this app is likely to live — a static host,
// GitHub Pages, or the single-file preview opened straight from disk — and survive refreshes.
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react';

export interface Location {
  path: string;
  query: URLSearchParams;
  href: string;
}

function read(): Location {
  const raw = typeof window === 'undefined' ? '' : window.location.hash.replace(/^#/, '') || '/';
  const [path, search = ''] = raw.split('?');
  return { path: normalise(path), query: new URLSearchParams(search), href: raw };
}

function normalise(p: string): string {
  const clean = ('/' + p).replace(/\/+/g, '/');
  return clean.length > 1 ? clean.replace(/\/$/, '') : clean;
}

let current = read();
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    current = read();
    listeners.forEach((l) => l());
  });
}

export function useLocation(): Location {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => current,
  );
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const target = '#' + (to.startsWith('/') ? to : '/' + to);
  if (opts.replace) {
    const url = window.location.href.split('#')[0] + target;
    window.history.replaceState(null, '', url);
    current = read();
    listeners.forEach((l) => l());
  } else if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

export function href(to: string): string {
  return '#' + (to.startsWith('/') ? to : '/' + to);
}

/** Match '/workspaces/:workspaceId' style patterns. Returns params or null. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/').filter(Boolean);
  const s = path.split('/').filter(Boolean);
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(s[i]);
    else if (p[i] !== s[i]) return null;
  }
  return params;
}

export function isActive(prefix: string, path: string): boolean {
  if (prefix === '/') return path === '/';
  return path === prefix || path.startsWith(prefix + '/');
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string; children: ReactNode };

export function Link({ to, onClick, ...rest }: LinkProps) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
  };
  return <a href={href(to)} onClick={handle} {...rest} />;
}
