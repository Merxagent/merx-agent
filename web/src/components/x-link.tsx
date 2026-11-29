import { X_HANDLE, X_URL } from "@/lib/site";

export function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M17.75 3h3.07l-6.71 7.67L22 21h-6.18l-4.84-6.33L5.44 21H2.37l7.18-8.2L2 3h6.33l4.38 5.79zm-1.08 16.18h1.7L7.4 4.73H5.58z" />
    </svg>
  );
}

/** Square icon button for the header, matching the theme toggle. */
export function XButton({ className = "" }: { className?: string }) {
  if (!X_URL) return null;
  return (
    <a
      href={X_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Merx Agent on X (${X_HANDLE})`}
      title={`Merx Agent on X · ${X_HANDLE}`}
      className={`size-9 items-center justify-center rounded-lg border border-line text-fg-muted transition-colors hover:border-line-strong hover:text-fg ${className}`}
    >
      <XIcon className="size-4" />
    </a>
  );
}
