import { explorerAddressUrl } from "@/lib/chain";
import { shortHex } from "@/lib/format";
import { CONTRACT_ADDRESS } from "@/lib/site";
import { CopyButton } from "./copy-button";

/** The project's contract address on chain 4663, with copy and explorer links. */
export function ContractAddress({ className = "", full = false }: { className?: string; full?: boolean }) {
  if (!CONTRACT_ADDRESS) return null;
  return (
    <div className={`inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-surface/70 py-1 pl-3 pr-1 font-mono text-[11px] text-fg-muted ${className}`}>
      <span className="shrink-0 text-fg-subtle">CA</span>
      <a
        href={explorerAddressUrl(CONTRACT_ADDRESS)}
        target="_blank"
        rel="noopener noreferrer"
        className="truncate text-fg hover:text-signal"
        title={`${CONTRACT_ADDRESS} · chain 4663`}
      >
        {full ? CONTRACT_ADDRESS : shortHex(CONTRACT_ADDRESS)}
      </a>
      <CopyButton text={CONTRACT_ADDRESS} label="Copy" className="h-6! shrink-0 px-2" />
    </div>
  );
}
