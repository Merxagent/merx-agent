import { GITHUB_REPO, GITHUB_URL, X_HANDLE, X_URL } from "@/lib/site";

const SQUARE = "size-9 items-center justify-center rounded-lg border border-line text-fg-muted transition-colors hover:border-line-strong hover:text-fg";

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
      className={`${SQUARE} ${className}`}
    >
      <XIcon className="size-4" />
    </a>
  );
}

export function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49l-.01-1.7c-2.78.62-3.37-1.21-3.37-1.21-.46-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.9 1.56 2.35 1.11 2.92.85.09-.66.35-1.11.64-1.37-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05a9.4 9.4 0 0 1 5 0c1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9l-.01 2.81c0 .27.18.6.69.49A10.23 10.23 0 0 0 22 12.23C22 6.58 17.52 2 12 2Z" />
    </svg>
  );
}

/** Square icon button for the header: the public source code. */
export function GitHubButton({ className = "" }: { className?: string }) {
  return (
    <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" aria-label={`Source code on GitHub (${GITHUB_REPO})`} title={`Source code · ${GITHUB_REPO}`} className={`${SQUARE} ${className}`}>
      <GitHubIcon className="size-4" />
    </a>
  );
}
