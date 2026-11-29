// Set NEXT_PUBLIC_SITE_URL at build time (it is inlined into client code) to serve the site from another address.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://merxagent.com").replace(/\/+$/, "");

/** The $MERX token contract on chain 4663. Null until it is deployed; every place that shows it is hidden meanwhile. */
export const CONTRACT_ADDRESS = null as `0x${string}` | null;
export const TOKEN_SYMBOL = "MERX";

/** The project's X account. Null until one exists; the X links are hidden meanwhile. */
export const X_HANDLE = "@merxagent" as string | null;
export const X_URL: string | null = X_HANDLE ? `https://x.com/${X_HANDLE.replace(/^@/, "")}` : null;

/** The public source repository. */
export const GITHUB_REPO = "Merxagent/merx-agent";
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;

export const SDK_VERSION = "0.5.0";
export const SDK_TARBALL_PATH = `/sdk/merxagent-sdk-${SDK_VERSION}.tgz`;
export const SDK_TARBALL_URL = `${SITE_URL}${SDK_TARBALL_PATH}`;
export const SDK_INSTALL = `npm install ${SDK_TARBALL_URL} viem`;
