import { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  Box,
  Cloud,
  Code2,
  Compass,
  Cpu,
  Database,
  Flame,
  Folder,
  Gauge,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  LayoutGrid,
  Lock,
  Mail,
  Music,
  Network,
  Radio,
  Rocket,
  Server,
  Shield,
  Sparkles,
  Terminal,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import type { AccentColor, Site } from '../types';
import { extractMonogram } from './search';

export const LUCIDE_ICON_MAP: Record<string, LucideIcon> = {
  server: Server,
  network: Network,
  globe: Globe,
  terminal: Terminal,
  'layout-grid': LayoutGrid,
  shield: Shield,
  cpu: Cpu,
  database: Database,
  cloud: Cloud,
  bot: Bot,
  code: Code2,
  'hard-drive': HardDrive,
  activity: Activity,
  lock: Lock,
  sparkles: Sparkles,
  compass: Compass,
  folder: Folder,
  rocket: Rocket,
  radio: Radio,
  wifi: Wifi,
  box: Box,
  'key-round': KeyRound,
  layers: Layers,
  gauge: Gauge,
  flame: Flame,
  'book-open': BookOpen,
  mail: Mail,
  music: Music,
};

export const LUCIDE_ICON_LIST: Array<{ key: string; label: string }> = [
  { key: 'server', label: '服务器' },
  { key: 'network', label: '节点网络' },
  { key: 'globe', label: '网站' },
  { key: 'terminal', label: '终端' },
  { key: 'layout-grid', label: '面板' },
  { key: 'shield', label: '安全' },
  { key: 'cloud', label: '云服务' },
  { key: 'database', label: '数据库' },
  { key: 'cpu', label: '算力' },
  { key: 'bot', label: 'AI 助手' },
  { key: 'code', label: '代码' },
  { key: 'hard-drive', label: '存储' },
  { key: 'activity', label: '监控' },
  { key: 'lock', label: '密钥' },
  { key: 'sparkles', label: '工具' },
  { key: 'rocket', label: '加速' },
  { key: 'radio', label: '代理' },
  { key: 'wifi', label: '网关' },
  { key: 'layers', label: '集群' },
  { key: 'gauge', label: '仪表盘' },
  { key: 'box', label: '容器' },
  { key: 'key-round', label: '鉴权' },
  { key: 'compass', label: '导航' },
  { key: 'folder', label: '目录' },
  { key: 'flame', label: '热门' },
  { key: 'book-open', label: '文档' },
  { key: 'mail', label: '邮箱' },
  { key: 'music', label: '影音' },
];

export interface AccentStyle {
  key: AccentColor;
  label: string;
  gradient: string;
  dot: string;
  softBg: string;
  ring: string;
}

export const ACCENT_COLORS: Record<AccentColor, AccentStyle> = {
  indigo: {
    key: 'indigo',
    label: '靛蓝',
    gradient: 'from-indigo-500 via-indigo-500 to-violet-600',
    dot: 'bg-indigo-500',
    softBg: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300',
    ring: 'ring-indigo-500/30',
  },
  cyan: {
    key: 'cyan',
    label: '青色',
    gradient: 'from-cyan-500 via-sky-500 to-blue-600',
    dot: 'bg-cyan-500',
    softBg: 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300',
    ring: 'ring-cyan-500/30',
  },
  emerald: {
    key: 'emerald',
    label: '翠绿',
    gradient: 'from-emerald-500 via-teal-500 to-cyan-600',
    dot: 'bg-emerald-500',
    softBg: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
    ring: 'ring-emerald-500/30',
  },
  violet: {
    key: 'violet',
    label: '紫罗兰',
    gradient: 'from-violet-500 via-purple-500 to-fuchsia-600',
    dot: 'bg-violet-500',
    softBg: 'bg-violet-500/12 text-violet-700 dark:text-violet-300',
    ring: 'ring-violet-500/30',
  },
  sky: {
    key: 'sky',
    label: '天蓝',
    gradient: 'from-sky-400 via-blue-500 to-indigo-600',
    dot: 'bg-sky-500',
    softBg: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
    ring: 'ring-sky-500/30',
  },
  amber: {
    key: 'amber',
    label: '琥珀',
    gradient: 'from-amber-400 via-orange-500 to-rose-500',
    dot: 'bg-amber-500',
    softBg: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
    ring: 'ring-amber-500/30',
  },
  rose: {
    key: 'rose',
    label: '玫红',
    gradient: 'from-rose-500 via-pink-500 to-fuchsia-600',
    dot: 'bg-rose-500',
    softBg: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
    ring: 'ring-rose-500/30',
  },
  orange: {
    key: 'orange',
    label: '橘橙',
    gradient: 'from-orange-500 via-amber-500 to-red-500',
    dot: 'bg-orange-500',
    softBg: 'bg-orange-500/12 text-orange-700 dark:text-orange-300',
    ring: 'ring-orange-500/30',
  },
};

export const ACCENT_COLOR_LIST: AccentStyle[] = Object.values(ACCENT_COLORS);

export function getAccentStyle(color?: string): AccentStyle {
  if (color && color in ACCENT_COLORS) {
    return ACCENT_COLORS[color as AccentColor];
  }
  return ACCENT_COLORS.indigo;
}

export function CategoryIcon({
  name,
  className = 'w-4 h-4',
}: {
  name: string;
  className?: string;
}) {
  const Icon = LUCIDE_ICON_MAP[name] || Folder;
  return <Icon className={className} />;
}

interface SmartSiteIconProps {
  site: Pick<Site, 'title' | 'url' | 'iconType' | 'iconValue' | 'accentColor'>;
  size?: 'sm' | 'md' | 'lg';
}

export function SmartSiteIcon({ site, size = 'md' }: SmartSiteIconProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const trimmedUrl = site.url.trim();
  const hasFetchableUrl =
    trimmedUrl.length > 0 &&
    (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmedUrl) || trimmedUrl.includes('.'));

  const faviconProxyUrl =
    (site.iconType === 'auto' || site.iconType === 'custom') && hasFetchableUrl
      ? `/api/meta/favicon?url=${encodeURIComponent(trimmedUrl)}${
          site.iconValue ? `&icon=${encodeURIComponent(site.iconValue)}` : ''
        }`
      : '';

  useEffect(() => {
    setImgFailed(false);
  }, [faviconProxyUrl, site.iconType, site.iconValue]);

  const accent = getAccentStyle(site.accentColor);
  const sizeClasses =
    size === 'sm'
      ? 'w-8 h-8 rounded-lg text-xs'
      : size === 'lg'
        ? 'w-12 h-12 rounded-2xl text-base'
        : 'w-10 h-10 rounded-xl text-sm';

  const iconInnerSize =
    size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';

  // Mode 1: Curated Lucide Vector Icon
  if (site.iconType === 'lucide') {
    const Icon = LUCIDE_ICON_MAP[site.iconValue] || Globe;
    return (
      <div
        className={`relative shrink-0 flex items-center justify-center bg-gradient-to-br ${accent.gradient} text-white shadow-sm ring-1 ring-inset ring-white/20 ${sizeClasses}`}
      >
        <Icon className={iconInnerSize} strokeWidth={2} />
      </div>
    );
  }

  // Mode 2: Auto or Custom Favicon (gracefully falls back to monogram tile)
  if ((site.iconType === 'auto' || site.iconType === 'custom') && faviconProxyUrl && !imgFailed) {
    return (
      <div
        className={`relative shrink-0 flex items-center justify-center bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-white/10 shadow-sm overflow-hidden ${sizeClasses}`}
      >
        <img
          src={faviconProxyUrl}
          alt={site.title}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-6 h-6 object-contain"
        />
      </div>
    );
  }

  // Mode 3: Monogram / Emoji / Fallback
  const label =
    site.iconType === 'monogram' && site.iconValue.trim()
      ? site.iconValue.trim().slice(0, 2)
      : extractMonogram(site.title, site.url);

  return (
    <div
      className={`relative shrink-0 flex items-center justify-center bg-gradient-to-br ${accent.gradient} text-white font-semibold tracking-tight shadow-sm ring-1 ring-inset ring-white/20 select-none ${sizeClasses}`}
    >
      {label}
    </div>
  );
}
