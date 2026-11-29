import type { ReactNode } from "react";
import { CopyButton } from "./copy-button";

export type Lang = "ts" | "json" | "bash" | "python";

const PATTERNS: Record<Lang, RegExp> = {
  ts: /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|from|const|let|await|async|return|new|export|function|if|else|true|false|null|undefined)\b|\b(\d+(?:\.\d+)?)\b/g,
  python: /(#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\b(import|from|as|def|return|await|async|with|for|in|if|else|True|False|None|print)\b|\b(\d+(?:\.\d+)?)\b/g,
  json: /()("(?:[^"\\\n]|\\.)*")|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?)\b/g,
  bash: /(#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'[^'\n]*')|(^\$|\bnpx\b|\bnpm\b|\bcurl\b|\bpip\b)/gm,
};

const CLASSES = ["tok-comment", "tok-string", "tok-keyword", "tok-number"];

function highlight(code: string, lang: Lang): ReactNode[] {
  const pattern = new RegExp(PATTERNS[lang].source, PATTERNS[lang].flags);
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code))) {
    if (match[0] === "") {
      pattern.lastIndex++;
      continue;
    }
    if (match.index > last) nodes.push(code.slice(last, match.index));
    const group = [1, 2, 3, 4].find((g) => match![g]) ?? 1;
    let className = CLASSES[group - 1];
    // JSON keys read better in the base color; values stay highlighted.
    if (lang === "json" && group === 2 && /^\s*:/.test(code.slice(pattern.lastIndex))) className = "tok-key";
    nodes.push(
      <span key={match.index} className={className}>
        {match[0]}
      </span>,
    );
    last = pattern.lastIndex;
  }
  if (last < code.length) nodes.push(code.slice(last));
  return nodes;
}

export function CodeBlock({
  code,
  lang = "ts",
  title,
  className = "",
  copy = true,
}: {
  code: string;
  lang?: Lang;
  title?: string;
  className?: string;
  copy?: boolean;
}) {
  const trimmed = code.trim();
  return (
    <div className={`code-panel relative overflow-hidden rounded-xl border ${className}`}>
      {title && (
        <div className="flex items-center gap-2 border-b border-[#1d2126] px-4 py-2.5">
          <span className="size-2 rounded-full bg-[#2b3139]" />
          <span className="font-mono text-[11px] text-[#8a929c]">{title}</span>
        </div>
      )}
      {copy && (
        <div className={`absolute right-2 ${title ? "top-1.5" : "top-2"}`}>
          <CopyButton text={trimmed} />
        </div>
      )}
      <pre className="overflow-x-auto p-4 pr-12 font-mono text-[12.5px] leading-[1.7]">
        <code>{highlight(trimmed, lang)}</code>
      </pre>
    </div>
  );
}
