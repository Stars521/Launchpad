import { useState, type MouseEvent } from 'react';
import { Check, Copy, CornerDownLeft, KeyRound, Pencil, Pin, User } from 'lucide-react';
import { SmartSiteIcon } from '../lib/icons';
import { formatDisplayHost, splitHighlightSegments } from '../lib/search';
import type { Site } from '../types';

interface SiteCardProps {
  site: Site;
  query?: string;
  selected?: boolean;
  onVisit: (site: Site) => void;
  onCopyUrl: (site: Site) => void;
  onCopyUsername: (site: Site) => void;
  onCopyPassword: (site: Site) => void;
  onEdit: (site: Site) => void;
  onContextMenu: (e: MouseEvent, site: Site) => void;
}

function HighlightText({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return <>{text}</>;
  const parts = splitHighlightSegments(text, query);
  return (
    <>
      {parts.map((part, idx) =>
        part.match ? (
          <mark
            key={idx}
            className="bg-indigo-500/20 dark:bg-indigo-400/25 text-indigo-700 dark:text-indigo-200 rounded-[3px] px-0.5"
          >
            {part.text}
          </mark>
        ) : (
          <span key={idx}>{part.text}</span>
        )
      )}
    </>
  );
}

export function SiteCard({
  site,
  query = '',
  selected = false,
  onVisit,
  onCopyUrl,
  onCopyUsername,
  onCopyPassword,
  onEdit,
  onContextMenu,
}: SiteCardProps) {
  const [copiedType, setCopiedType] = useState<'url' | 'user' | 'pass' | null>(null);
  const host = formatDisplayHost(site.url);
  const hasCreds = Boolean(site.loginUsername || site.loginPassword);

  function triggerCopy(
    e: MouseEvent,
    type: 'url' | 'user' | 'pass',
    handler: (s: Site) => void
  ) {
    e.preventDefault();
    e.stopPropagation();
    handler(site);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 1400);
  }

  function handleEdit(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    onEdit(site);
  }

  const tooltipLines = [site.title];
  if (site.description) tooltipLines.push(site.description);
  if (site.loginUsername) tooltipLines.push(`账号: ${site.loginUsername}`);
  if (site.loginPassword && site.autoCopyPassword) tooltipLines.push('点击打开时自动复制密码');
  tooltipLines.push(site.url);

  return (
    <a
      href={site.url}
      target={site.openInNewTab ? '_blank' : '_self'}
      rel="noopener noreferrer"
      onClick={() => onVisit(site)}
      onContextMenu={(e) => onContextMenu(e, site)}
      title={tooltipLines.join('\n')}
      className={`site-tile group relative h-full flex items-center gap-3.5 px-4 py-3.5 rounded-2xl text-left no-underline transition-all ${
        selected
          ? 'ring-2 ring-indigo-500/80 border-indigo-500/60 dark:border-indigo-400/70 bg-indigo-500/[0.04] dark:bg-indigo-500/[0.09]'
          : ''
      }`}
    >
      {/* Icon with subtle status dot */}
      <div className="relative shrink-0">
        <SmartSiteIcon site={site} size="md" />
        {site.lastStatus === 'online' && (
          <span
            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#161a24]"
            title={`在线${site.lastLatencyMs ? ` · ${site.lastLatencyMs}ms` : ''}`}
          />
        )}
        {site.lastStatus === 'offline' && (
          <span
            className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#161a24]"
            title="最近检测不可达"
          />
        )}
      </div>

      {/* Full-width text area */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="font-medium text-[14.5px] text-slate-900 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-300 transition-colors">
            <HighlightText text={site.title} query={query} />
          </span>
          {site.pinned && (
            <Pin className="w-3 h-3 text-amber-500/85 fill-amber-500/25 shrink-0" />
          )}
          {hasCreds && (
            <KeyRound
              className="w-3 h-3 text-indigo-500/70 dark:text-indigo-400/75 shrink-0"
              aria-label="已保存登录凭证"
            />
          )}
        </div>

        <div className="mt-0.5 text-xs font-mono text-slate-400 dark:text-slate-500 truncate">
          <HighlightText text={host} query={query} />
        </div>

        {site.description && (
          <div className="mt-1 text-[11.5px] text-slate-500 dark:text-slate-400/85 truncate">
            <HighlightText text={site.description} query={query} />
          </div>
        )}
      </div>

      {/* Keyboard selection Enter badge */}
      {selected && (
        <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[10px] font-mono shrink-0 group-hover:hidden">
          <CornerDownLeft className="w-2.5 h-2.5" />
          打开
        </span>
      )}

      {/* Floating hover action capsule (zero layout width when idle) */}
      <div className="flex sm:absolute sm:right-2.5 sm:top-2.5 items-center gap-0.5 sm:px-1 sm:py-0.5 sm:rounded-xl sm:bg-white/95 sm:dark:bg-slate-800/95 sm:border sm:border-slate-200/80 sm:dark:border-white/10 sm:shadow-md sm:backdrop-blur-md opacity-100 sm:opacity-0 sm:pointer-events-none sm:group-hover:opacity-100 sm:group-hover:pointer-events-auto transition-all shrink-0">
        {site.loginUsername && (
          <button
            type="button"
            onClick={(e) => triggerCopy(e, 'user', onCopyUsername)}
            title={`复制账号：${site.loginUsername}`}
            aria-label="复制登录账号"
            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500 dark:hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors cursor-pointer"
          >
            {copiedType === 'user' ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <User className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        {site.loginPassword && (
          <button
            type="button"
            onClick={(e) => triggerCopy(e, 'pass', onCopyPassword)}
            title="复制登录密码"
            aria-label="复制登录密码"
            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500 dark:hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors cursor-pointer"
          >
            {copiedType === 'pass' ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <KeyRound className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={(e) => triggerCopy(e, 'url', onCopyUrl)}
          title="复制网址"
          aria-label="复制网址"
          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500 dark:hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors cursor-pointer"
        >
          {copiedType === 'url' ? (
            <Check className="w-3.5 h-3.5 text-emerald-500" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={handleEdit}
          title="编辑"
          aria-label="编辑站点"
          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500 dark:hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors cursor-pointer"
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
      </div>
    </a>
  );
}
