// RESTART identity.
// Mark: a heavy lowercase "r" with a small square held at the end of its arm — the square is your saved place,
// set apart from the letter the way a bookmark sits just outside the page.
// Wordmark: "re" in a quieter grey, "start" in full ink. Starting again, without ornament.

export function LogoMark({ size = 22, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <path d="M5.5 19.5V7.6h3.7v2.1c.85-1.6 2.25-2.35 4.2-2.35v3.7c-2.65-.12-4.2.9-4.2 3.6v4.85z" fill="currentColor" />
      <rect x="15.3" y="7.6" width="3.7" height="3.7" rx="0.7" fill="currentColor" />
    </svg>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`wordmark ${className}`} aria-label="RESTART">
      <span aria-hidden="true" className="wordmark__re">re</span>
      <span aria-hidden="true">start</span>
    </span>
  );
}
