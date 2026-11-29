import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-hosted in Docker: .next/standalone holds server.js and only the node_modules files it needs.
  output: "standalone",
  // The Base Account wallet pulls in the CDP SDK on the server. Its x402 helpers lazily import optional
  // packages Merx Agent never uses, so load it from node_modules at runtime instead of bundling it.
  serverExternalPackages: ["@coinbase/cdp-sdk"],
  // A stray lockfile higher up in the directory tree would otherwise be picked as the root.
  turbopack: {
    root: path.join(__dirname),
  },
  // A wallet-connected site must never be framed by another site (clickjacking), sniffed into another content type,
  // or leak full URLs to other origins.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
