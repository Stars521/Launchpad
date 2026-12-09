import type { AuthStatus, AuthUser, Category, Site, SiteMeta } from '../types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  { skipAuthCallback = false }: { skipAuthCallback?: boolean } = {}
): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (res.status === 401 && !skipAuthCallback) {
    unauthorizedHandler?.();
  }

  let data: Record<string, unknown> = {};
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : `请求失败 (${res.status})`;
    throw new ApiError(res.status, message);
  }

  return data as T;
}

export const api = {
  auth: {
    status: () => request<AuthStatus>('/api/auth/status', {}, { skipAuthCallback: true }),
    setup: (password: string, username?: string) =>
      request<{ user: AuthUser }>(
        '/api/auth/setup',
        {
          method: 'POST',
          body: JSON.stringify({ password, ...(username ? { username } : {}) }),
        },
        { skipAuthCallback: true }
      ),
    login: (password: string, rememberMe: boolean, username?: string) =>
      request<{ user: AuthUser }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ password, rememberMe, ...(username ? { username } : {}) }),
        },
        { skipAuthCallback: true }
      ),
    logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    logoutAll: () => request<{ ok: boolean }>('/api/auth/logout-all', { method: 'POST' }),
    changePassword: (currentPassword: string, newPassword: string) =>
      request<{ ok: boolean }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
  },

  categories: {
    list: () => request<{ categories: Category[] }>('/api/categories'),
    create: (payload: { name: string; icon: string; color: string }) =>
      request<{ category: Category }>('/api/categories', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: number, payload: Partial<{ name: string; icon: string; color: string; sortOrder: number }>) =>
      request<{ category: Category }>(`/api/categories/${id}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    remove: (id: number) =>
      request<{ ok: boolean }>(`/api/categories/${id}`, { method: 'DELETE' }),
  },

  sites: {
    list: () => request<{ sites: Site[] }>('/api/sites'),
    create: (payload: {
      title: string;
      url: string;
      description?: string;
      categoryId?: number | null;
      tags?: string[];
      iconType?: Site['iconType'];
      iconValue?: string;
      accentColor?: string;
      pinned?: boolean;
      openInNewTab?: boolean;
      loginUsername?: string;
      loginPassword?: string;
      autoCopyPassword?: boolean;
    }) =>
      request<{ site: Site }>('/api/sites', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (
      id: number,
      payload: Partial<{
        title: string;
        url: string;
        description: string;
        categoryId: number | null;
        tags: string[];
        iconType: Site['iconType'];
        iconValue: string;
        accentColor: string;
        pinned: boolean;
        openInNewTab: boolean;
        sortOrder: number;
        loginUsername: string;
        loginPassword: string;
        autoCopyPassword: boolean;
      }>
    ) =>
      request<{ site: Site }>(`/api/sites/${id}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    remove: (id: number) =>
      request<{ ok: boolean }>(`/api/sites/${id}`, { method: 'DELETE' }),
    batchImport: (payload: { text: string; categoryId: number | null; tags: string[] }) =>
      request<{ created: Site[]; skipped: number; invalid: number }>('/api/sites/batch', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    recordVisit: (id: number) =>
      request<{ site: Site }>(`/api/sites/${id}/visit`, { method: 'POST' }),
    checkOne: (id: number) =>
      request<{ site: Site; httpStatus: number | null }>(`/api/sites/${id}/check`, {
        method: 'POST',
      }),
    checkAll: () =>
      request<{ sites: Site[] }>('/api/sites/check-all', { method: 'POST' }),
  },

  meta: {
    fetch: (url: string) =>
      request<{ meta: SiteMeta }>('/api/meta/fetch', {
        method: 'POST',
        body: JSON.stringify({ url }),
      }),
  },

  backup: {
    exportData: (includeSecrets = false) =>
      request<Record<string, unknown>>(
        `/api/backup/export${includeSecrets ? '?includeSecrets=1' : ''}`
      ),
    importData: (mode: 'merge' | 'replace', data: unknown) =>
      request<{
        ok: boolean;
        categoriesImported: number;
        sitesImported: number;
        skipped: number;
      }>('/api/backup/import', {
        method: 'POST',
        body: JSON.stringify({ mode, data }),
      }),
  },
};
