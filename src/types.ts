export type IconType = 'auto' | 'lucide' | 'monogram' | 'custom';
export type SiteStatus = 'unknown' | 'online' | 'offline';
export type AccentColor =
  | 'indigo'
  | 'cyan'
  | 'emerald'
  | 'violet'
  | 'amber'
  | 'rose'
  | 'sky'
  | 'orange';

export interface AuthUser {
  id: number;
  username: string;
}

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

export interface Category {
  id: number;
  name: string;
  icon: string;
  color: AccentColor | string;
  sortOrder: number;
  createdAt: string;
}

export interface Site {
  id: number;
  title: string;
  url: string;
  description: string;
  categoryId: number | null;
  tags: string[];
  iconType: IconType;
  iconValue: string;
  accentColor: AccentColor | string;
  pinned: boolean;
  openInNewTab: boolean;
  sortOrder: number;
  visitCount: number;
  lastVisitedAt: string | null;
  lastStatus: SiteStatus;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  loginUsername: string;
  loginPassword: string;
  autoCopyPassword: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SiteMeta {
  url: string;
  title: string;
  description: string;
  faviconUrl: string;
  reachable: boolean;
  latencyMs: number | null;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}
