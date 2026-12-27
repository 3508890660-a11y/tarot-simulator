import React from 'react';

/** 安全轻量 Markdown 排版渲染（纯 React 元素输出，不使用 innerHTML） */
function inlineFormat(text: string, keyPrefix: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
      return <strong key={`${keyPrefix}-b${i}`} className="font-bold text-[#f7e6b8]">{p.slice(2, -2)}</strong>;
    }
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) {
      return <code key={`${keyPrefix}-c${i}`} className="rounded bg-white/10 px-1 py-0.5 text-[0.92em] text-[#bfece2]">{p.slice(1, -1)}</code>;
    }
    return <React.Fragment key={`${keyPrefix}-t${i}`}>{p}</React.Fragment>;
  });
}

export const MarkdownLite: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  const lines = text.split(/\r?\n/);
  return (
    <div className={`space-y-2.5 break-words text-sm leading-7 text-[#efe6d2] ${className}`}>
      {lines.map((line, idx) => {
        const t = line.trim();
        if (!t) return <div key={idx} className="h-1" />;
        if (t.startsWith('### ')) return <h4 key={idx} className="pt-2 text-sm font-bold text-[#f2d892]">{inlineFormat(t.slice(4), `h4-${idx}`)}</h4>;
        if (t.startsWith('## ')) return <h3 key={idx} className="pt-3 text-base font-bold text-[#f2d892] border-b border-[#d1aa5e]/20 pb-1">{inlineFormat(t.slice(3), `h3-${idx}`)}</h3>;
        if (t.startsWith('# ')) return <h2 key={idx} className="pt-2 text-lg font-bold text-[#f7e6b8]">{inlineFormat(t.slice(2), `h2-${idx}`)}</h2>;
        if (/^[-*•]\s+/.test(t)) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="shrink-0 text-[#d4af61]">•</span>
              <span className="flex-1">{inlineFormat(t.replace(/^[-*•]\s+/, ''), `li-${idx}`)}</span>
            </div>
          );
        }
        const ordered = t.match(/^(\d+)[.、)]\s+(.+)$/);
        if (ordered) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="w-5 shrink-0 font-semibold text-[#e8c77e]">{ordered[1]}.</span>
              <span className="flex-1">{inlineFormat(ordered[2], `ol-${idx}`)}</span>
            </div>
          );
        }
        return <p key={idx}>{inlineFormat(line, `p-${idx}`)}</p>;
      })}
    </div>
  );
};
