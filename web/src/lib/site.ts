import { trimTrailingSlashes } from "../../sdk/src/url.ts";

// Set NEXT_PUBLIC_SITE_URL at build time (it is inlined into client code) to serve the site from another address.
export const SITE_URL = trimTrailingSlashes(process.env.NEXT_PUBLIC_SITE_URL || "https://merxagent.com");

/**
 * The $MERX token contract on chain 4663, set at build time with NEXT_PUBLIC_MERX_TOKEN_ADDRESS. Null until launch:
 * every place that shows it is hidden and every holder benefit stays off meanwhile.
 */
const TOKEN_ENV = process.env.NEXT_PUBLIC_MERX_TOKEN_ADDRESS?.trim() ?? "";
export const CONTRACT_ADDRESS = (/^0x[0-9a-fA-F]{40}$/.test(TOKEN_ENV) ? TOKEN_ENV : null) as `0x${string}` | null;
export const TOKEN_SYMBOL = "MERX";

/** The project's X account. Null until one exists; the X links are hidden meanwhile. */
export const X_HANDLE = "@merxagent" as string | null;
export const X_URL: string | null = X_HANDLE ? `https://x.com/${X_HANDLE.replace(/^@/, "")}` : null;

/** The public source repository. */
export const GITHUB_REPO = "Merxagent/merx-agent";
export const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;

export const SDK_VERSION = "0.11.0";
export const SDK_TARBALL_PATH = `/sdk/merxagent-sdk-${SDK_VERSION}.tgz`;
export const SDK_TARBALL_URL = `${SITE_URL}${SDK_TARBALL_PATH}`;
export const SDK_INSTALL = `npm install ${SDK_TARBALL_URL} viem`;
