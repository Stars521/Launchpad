import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  Activity,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  SearchX,
  Settings,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { SettingsModal, type SettingsTabKey } from './components/SettingsModal';
import { SiteCard } from './components/SiteCard';
import { SiteModal } from './components/SiteModal';
import { ToastContainer } from './components/Toast';
import { api, ApiError, setUnauthorizedHandler } from './lib/api';
import { copyToClipboard } from './lib/clipboard';
import { looksLikeUrl, searchSites } from './lib/search';
import type { AuthUser, Category, Site, ToastMessage } from './types';

interface ContextMenuState {
  site: Site;
  x: number;
  y: number;
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('launchpad_theme');
    return saved ? saved === 'dark' : true;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('launchpad_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Auth state
  const [authLoading, setAuthLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);

  // Data
  const [dataLoading, setDataLoading] = useState(false);
  const [sites, setSites] = useState<Site[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  // Search & category filter
  const [query, setQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all'>('all');

  // Keyboard selection
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboardNavActive, setKeyboardNavActive] = useState(false);

  // Modals & menus
  const [siteModal, setSiteModal] = useState<{
    open: boolean;
    site: Site | null;
    initialUrl?: string;
    initialTitle?: string;
    initialMode?: 'single' | 'batch';
  }>({ open: false, site: null });

  const [settingsModal, setSettingsModal] = useState<{
    open: boolean;
    initialTab: SettingsTabKey;
  }>({ open: false, initialTab: 'categories' });

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-2), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadWorkspace = useCallback(async () => {
    setDataLoading(true);
    try {
      const [catRes, siteRes] = await Promise.all([
        api.categories.list(),
        api.sites.list(),
      ]);
      setCategories(catRes.categories);
      setSites(siteRes.sites);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) {
        notify('error', '加载站点失败，请刷新重试');
      }
    } finally {
      setDataLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setSites([]);
      setCategories([]);
    });

    api.auth
      .status()
      .then((status) => {
        setInitialized(status.initialized);
        setUser(status.authenticated ? status.user : null);
      })
      .catch(() => setUser(null))
      .finally(() => setAuthLoading(false));

    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    if (user) {
      loadWorkspace();
    }
  }, [user, loadWorkspace]);

  // Close context menu on any outside click / scroll / Escape
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [contextMenu]);

  // Count per category
  const countByCategory = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of sites) {
      if (s.categoryId !== null) {
        map.set(s.categoryId, (map.get(s.categoryId) || 0) + 1);
      }
    }
    return map;
  }, [sites]);

  // Only display categories that actually have sites (or the active one)
  const visibleCategories = useMemo(
    () =>
      categories.filter(
        (c) => (countByCategory.get(c.id) || 0) > 0 || selectedCategoryId === c.id
      ),
    [categories, countByCategory, selectedCategoryId]
  );

  // Visible sites
  const visibleSites = useMemo(() => {
    const base =
      selectedCategoryId === 'all'
        ? sites
        : sites.filter((s) => s.categoryId === selectedCategoryId);

    if (query.trim()) {
      return searchSites(base, categories, query);
    }

    return [...base].sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        a.sortOrder - b.sortOrder ||
        b.id - a.id
    );
  }, [sites, categories, selectedCategoryId, query]);

  // Reset active index when query or category changes
  useEffect(() => {
    setActiveIndex(0);
    if (!query.trim()) {
      setKeyboardNavActive(false);
    }
  }, [query, selectedCategoryId]);

  // Group visible sites by category when viewing "all" with no search & multiple populated categories
  const groupedSections = useMemo(() => {
    if (query.trim() || selectedCategoryId !== 'all') return null;

    const catOrder = new Map(categories.map((c, idx) => [c.id, { cat: c, idx }]));
    const buckets = new Map<number | 'uncategorized', Site[]>();

    for (const site of visibleSites) {
      const key =
        site.categoryId !== null && catOrder.has(site.categoryId)
          ? site.categoryId
          : 'uncategorized';
      const arr = buckets.get(key) || [];
      arr.push(site);
      buckets.set(key, arr);
    }

    if (buckets.size <= 1) return null;

    const sections: Array<{ key: string; title: string; sites: Site[] }> = [];
    for (const cat of categories) {
      const items = buckets.get(cat.id);
      if (items && items.length > 0) {
        sections.push({ key: String(cat.id), title: cat.name, sites: items });
      }
    }
    const uncat = buckets.get('uncategorized');
    if (uncat && uncat.length > 0) {
      sections.push({ key: 'uncategorized', title: '未分组', sites: uncat });
    }
    return sections;
  }, [visibleSites, categories, query, selectedCategoryId]);

  // Flat render order (matches groupedSections if grouped, otherwise visibleSites)
  const orderedSitesForNav = useMemo(() => {
    if (!groupedSections) return visibleSites;
    return groupedSections.flatMap((s) => s.sites);
  }, [groupedSections, visibleSites]);

  const handleVisit = useCallback(
    (site: Site) => {
      if (site.autoCopyPassword && site.loginPassword) {
        copyToClipboard(site.loginPassword).then((ok) => {
          if (ok) {
            notify(
              'success',
              site.loginUsername
                ? `已复制密码（账号：${site.loginUsername}）`
                : `已复制「${site.title}」登录密码，可直接粘贴`
            );
          }
        });
      }
      api.sites
        .recordVisit(site.id)
        .then(({ site: updated }) => {
          setSites((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        })
        .catch(() => {});
    },
    [notify]
  );

  const handleOpenSite = useCallback(
    (site: Site) => {
      handleVisit(site);
      window.open(site.url, site.openInNewTab ? '_blank' : '_self', 'noopener,noreferrer');
    },
    [handleVisit]
  );

  // Global keyboard shortcuts & arrow navigation across sites
  useEffect(() => {
    if (!user) return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }

      if (siteModal.open || settingsModal.open) return;

      const target = e.target as HTMLElement | null;
      const inSearch = target === searchRef.current;
      const inOtherField =
        !inSearch &&
        (target?.tagName === 'INPUT' ||
          target?.tagName === 'TEXTAREA' ||
          target?.tagName === 'SELECT');

      if (inOtherField) return;

      if (e.key === '/' && !inSearch) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }

      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
        } else if (query) {
          setQuery('');
        } else {
          setKeyboardNavActive(false);
          searchRef.current?.blur();
        }
        return;
      }

      if (orderedSitesForNav.length > 0) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          e.preventDefault();
          setKeyboardNavActive(true);
          setActiveIndex((prev) =>
            !keyboardNavActive && !query.trim()
              ? 0
              : (prev + 1) % orderedSitesForNav.length
          );
          return;
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
          e.preventDefault();
          setKeyboardNavActive(true);
          setActiveIndex((prev) =>
            !keyboardNavActive && !query.trim()
              ? orderedSitesForNav.length - 1
              : (prev - 1 + orderedSitesForNav.length) % orderedSitesForNav.length
          );
          return;
        }
        if (e.key === 'Enter' && (query.trim() || keyboardNavActive)) {
          e.preventDefault();
          const chosen = orderedSitesForNav[activeIndex] || orderedSitesForNav[0];
          if (chosen) handleOpenSite(chosen);
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    user,
    query,
    siteModal.open,
    settingsModal.open,
    contextMenu,
    orderedSitesForNav,
    activeIndex,
    keyboardNavActive,
    handleOpenSite,
  ]);

  async function handleLogout() {
    try {
      await api.auth.logout();
    } finally {
      setUser(null);
      setSites([]);
      setCategories([]);
      setQuery('');
      setSelectedCategoryId('all');
    }
  }

  function handleCopyUrl(site: Site) {
    copyToClipboard(site.url).then((ok) => {
      if (ok) notify('success', `已复制网址：${site.url}`);
      else notify('error', '复制失败');
    });
  }

  function handleCopyUsername(site: Site) {
    if (!site.loginUsername) return;
    copyToClipboard(site.loginUsername).then((ok) => {
      if (ok) notify('success', `已复制账号：${site.loginUsername}`);
      else notify('error', '复制失败');
    });
  }

  function handleCopyPassword(site: Site) {
    if (!site.loginPassword) return;
    copyToClipboard(site.loginPassword).then((ok) => {
      if (ok) {
        notify(
          'success',
          site.loginUsername
            ? `已复制「${site.title}」密码（账号：${site.loginUsername}）`
            : `已复制「${site.title}」登录密码`
        );
      } else {
        notify('error', '复制失败');
      }
    });
  }

  async function handleTogglePin(site: Site) {
    try {
      const { site: updated } = await api.sites.update(site.id, {
        pinned: !site.pinned,
      });
      setSites((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      notify('info', updated.pinned ? `已置顶「${updated.title}」` : `已取消置顶`);
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : '操作失败');
    }
  }

  async function handleCheckOne(site: Site) {
    try {
      notify('info', `正在检测 ${site.title}...`);
      const { site: updated } = await api.sites.checkOne(site.id);
      setSites((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      if (updated.lastStatus === 'online') {
        notify('success', `${updated.title} 在线 (${updated.lastLatencyMs}ms)`);
      } else {
        notify('error', `${updated.title} 暂不可达`);
      }
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : '检测失败');
    }
  }

  async function handleCheckAll() {
    if (checkingAll || sites.length === 0) return;
    setCheckingAll(true);
    try {
      const { sites: updated } = await api.sites.checkAll();
      setSites(updated);
      const on = updated.filter((s) => s.lastStatus === 'online').length;
      const off = updated.filter((s) => s.lastStatus === 'offline').length;
      notify('info', `检测完成：${on} 个在线${off > 0 ? `，${off} 个不可达` : ''}`);
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : '检测失败');
    } finally {
      setCheckingAll(false);
    }
  }

  async function handleDeleteSite(site: Site) {
    if (!window.confirm(`确定删除「${site.title}」吗？`)) return;
    try {
      await api.sites.remove(site.id);
      setSites((prev) => prev.filter((s) => s.id !== site.id));
      notify('info', `已删除「${site.title}」`);
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : '删除失败');
    }
  }

  function handleCardContextMenu(e: MouseEvent, site: Site) {
    e.preventDefault();
    const menuWidth = 200;
    const extraRows = (site.loginUsername ? 34 : 0) + (site.loginPassword ? 34 : 0);
    const menuHeight = 236 + extraRows;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 12);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 12);
    setContextMenu({ site, x, y });
  }

  function handleAddFromSearch() {
    const trimmed = query.trim();
    if (looksLikeUrl(trimmed)) {
      setSiteModal({
        open: true,
        site: null,
        initialUrl: /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
        initialMode: 'single',
      });
    } else {
      setSiteModal({
        open: true,
        site: null,
        initialTitle: trimmed,
        initialMode: 'single',
      });
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-500" />
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        initialized={initialized}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onAuthenticated={(loggedInUser) => {
          setInitialized(true);
          setUser(loggedInUser);
        }}
      />
    );
  }

  const hasQuery = Boolean(query.trim());
  const isNavHighlightEnabled = hasQuery || keyboardNavActive;
  const activeSiteId = isNavHighlightEnabled ? orderedSitesForNav[activeIndex]?.id : undefined;

  return (
    <div className="relative min-h-screen flex flex-col text-slate-900 dark:text-slate-100">
      <div className="launchpad-backdrop">
        <div className="orb-primary" />
      </div>

      {/* Slim Minimal Header */}
      <header className="relative z-10 w-full max-w-4xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setQuery('');
            setSelectedCategoryId('all');
            setKeyboardNavActive(false);
          }}
          className="flex items-center gap-2.5 group cursor-pointer"
        >
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-sm shadow-indigo-500/25 ring-1 ring-inset ring-white/20">
            <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="currentColor">
              <rect x="3" y="3" width="7.5" height="7.5" rx="2.2" fillOpacity="0.96" />
              <rect x="13.5" y="3" width="7.5" height="7.5" rx="2.2" fillOpacity="0.65" />
              <rect x="3" y="13.5" width="7.5" height="7.5" rx="2.2" fillOpacity="0.65" />
              <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2.2" fillOpacity="0.96" />
            </svg>
          </div>
          <span className="font-semibold text-[15px] tracking-tight text-slate-900 dark:text-white">
            Launchpad
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/8 transition-colors cursor-pointer"
            title={darkMode ? '切换浅色模式' : '切换深色模式'}
            aria-label={darkMode ? '切换浅色模式' : '切换深色模式'}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsModal({ open: true, initialTab: 'categories' })}
            className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/8 transition-colors cursor-pointer"
            title="管理与设置（分组 / 测活 / 备份 / 密码）"
            aria-label="设置与管理"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
            title="锁定退出"
            aria-label="锁定退出"
          >
            <LogOut className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setSiteModal({ open: true, site: null, initialMode: 'single' })}
            className="ml-1.5 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 text-xs font-medium shadow-xs active:scale-[0.98] transition-all cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加网址</span>
          </button>
        </div>
      </header>

      {/* Main Centered Canvas */}
      <main className="relative z-10 flex-1 w-full max-w-4xl mx-auto px-5 sm:px-8 pt-8 sm:pt-14 pb-10">
        {/* Hero Spotlight Search */}
        <div className="max-w-xl mx-auto">
          <div className="relative group">
            <Search className="w-4.5 h-4.5 text-slate-400 group-focus-within:text-indigo-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none transition-colors" />
            <input
              ref={searchRef}
              id="launchpad-search"
              name="search"
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入网站名、域名片段（如 panel / pnl）、备注或拼音..."
              className="w-full pl-11 pr-20 py-3.5 rounded-2xl bg-white/95 dark:bg-slate-900/85 border border-slate-200/90 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-lg shadow-slate-900/5 dark:shadow-black/30 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500/70 transition-all"
            />
            <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="清空搜索"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <kbd className="hidden sm:inline-block px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-white/6 border border-slate-200/80 dark:border-white/10 text-[11px] font-mono text-slate-400">
                  ⌘K
                </kbd>
              )}
            </div>
          </div>

          {/* Smart Category Pills (only non-empty categories shown) */}
          {(visibleCategories.length > 0 || sites.length > 0) && (
            <div className="mt-4 flex items-center justify-center flex-wrap gap-1.5">
              {visibleCategories.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId('all')}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    selectedCategoryId === 'all'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/8'
                  }`}
                >
                  全部
                  <span className="ml-1 opacity-60 font-mono text-[11px]">{sites.length}</span>
                </button>
              )}

              {visibleCategories.map((cat) => {
                const count = countByCategory.get(cat.id) || 0;
                const active = selectedCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(active ? 'all' : cat.id)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/8'
                    }`}
                  >
                    {cat.name}
                    <span className="ml-1 opacity-60 font-mono text-[11px]">{count}</span>
                  </button>
                );
              })}

              {visibleCategories.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSettingsModal({ open: true, initialTab: 'categories' })}
                  title="管理分组"
                  aria-label="管理分组"
                  className="p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/8 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Sites Grid */}
        <div className="mt-9">
          {dataLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="h-[78px] rounded-2xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/60 dark:border-white/6 animate-pulse"
                />
              ))}
            </div>
          ) : visibleSites.length === 0 ? (
            <div className="max-w-sm mx-auto text-center py-12">
              <div className="w-11 h-11 rounded-2xl bg-slate-200/70 dark:bg-white/6 text-slate-400 flex items-center justify-center mx-auto mb-3.5">
                <SearchX className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {hasQuery ? `未找到匹配「${query.trim()}」的网址` : '这里还没有添加网址'}
              </p>
              <div className="mt-4 flex items-center justify-center flex-wrap gap-2">
                {hasQuery ? (
                  <>
                    <button
                      type="button"
                      onClick={handleAddFromSearch}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>添加「{query.trim()}」</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-200/70 dark:bg-white/8 text-slate-600 dark:text-slate-300 text-xs font-medium cursor-pointer"
                    >
                      清空搜索
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setSiteModal({ open: true, site: null, initialMode: 'single' })
                      }
                      className="px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium cursor-pointer"
                    >
                      添加第一个网址
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSiteModal({ open: true, site: null, initialMode: 'batch' })
                      }
                      className="px-4 py-1.5 rounded-xl bg-slate-200/70 dark:bg-white/8 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
                    >
                      批量粘贴导入
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : groupedSections ? (
            <div className="space-y-8">
              {groupedSections.map((section) => (
                <section key={section.key}>
                  <h2 className="text-xs font-medium text-slate-400 dark:text-slate-500 mb-3 px-0.5">
                    {section.title}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {section.sites.map((site) => (
                      <SiteCard
                        key={site.id}
                        site={site}
                        query={query}
                        selected={site.id === activeSiteId}
                        onVisit={handleVisit}
                        onCopyUrl={handleCopyUrl}
                        onCopyUsername={handleCopyUsername}
                        onCopyPassword={handleCopyPassword}
                        onEdit={(s) => setSiteModal({ open: true, site: s })}
                        onContextMenu={handleCardContextMenu}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div
              className={`grid gap-3.5 ${
                visibleSites.length <= 2
                  ? 'grid-cols-1 sm:grid-cols-2 max-w-2xl mx-auto'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {visibleSites.map((site) => (
                <SiteCard
                  key={site.id}
                  site={site}
                  query={query}
                  selected={site.id === activeSiteId}
                  onVisit={handleVisit}
                  onCopyUrl={handleCopyUrl}
                  onCopyUsername={handleCopyUsername}
                  onCopyPassword={handleCopyPassword}
                  onEdit={(s) => setSiteModal({ open: true, site: s })}
                  onContextMenu={handleCardContextMenu}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Whisper-quiet Useful Footer */}
      <footer className="relative z-10 py-5 px-4 flex items-center justify-center flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400 dark:text-slate-500">
        {isNavHighlightEnabled && orderedSitesForNav.length > 0 ? (
          <span>↑↓ 选择 · 按 Enter 立即打开选中网站 · ESC 取消</span>
        ) : (
          <>
            <span>共 {sites.length} 个网址</span>
            {sites.length > 0 && (
              <button
                type="button"
                onClick={handleCheckAll}
                disabled={checkingAll}
                className="inline-flex items-center gap-1 hover:text-indigo-500 dark:hover:text-indigo-400 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {checkingAll ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Activity className="w-3 h-3" />
                )}
                <span>{checkingAll ? '测活中...' : '检测状态'}</span>
              </button>
            )}
            <span className="hidden sm:inline">按 / 搜索 · 右键卡片更多操作</span>
          </>
        )}
      </footer>

      {/* Native-feeling Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 p-1.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-white/10 shadow-2xl text-xs animate-modal-in"
        >
          <ContextMenuItem
            icon={<ExternalLink className="w-3.5 h-3.5" />}
            label="打开网址"
            onClick={() => {
              const s = contextMenu.site;
              setContextMenu(null);
              handleOpenSite(s);
            }}
          />
          {contextMenu.site.loginUsername && (
            <ContextMenuItem
              icon={<User className="w-3.5 h-3.5 text-indigo-500" />}
              label={`复制账号（${contextMenu.site.loginUsername}）`}
              onClick={() => {
                const s = contextMenu.site;
                setContextMenu(null);
                handleCopyUsername(s);
              }}
            />
          )}
          {contextMenu.site.loginPassword && (
            <ContextMenuItem
              icon={<KeyRound className="w-3.5 h-3.5 text-indigo-500" />}
              label="复制登录密码"
              onClick={() => {
                const s = contextMenu.site;
                setContextMenu(null);
                handleCopyPassword(s);
              }}
            />
          )}
          <ContextMenuItem
            icon={<Copy className="w-3.5 h-3.5" />}
            label="复制链接"
            onClick={() => {
              const s = contextMenu.site;
              setContextMenu(null);
              handleCopyUrl(s);
            }}
          />
          <ContextMenuItem
            icon={
              contextMenu.site.pinned ? (
                <PinOff className="w-3.5 h-3.5 text-amber-500" />
              ) : (
                <Pin className="w-3.5 h-3.5 text-amber-500" />
              )
            }
            label={contextMenu.site.pinned ? '取消置顶' : '置顶常用'}
            onClick={() => {
              const s = contextMenu.site;
              setContextMenu(null);
              handleTogglePin(s);
            }}
          />
          <ContextMenuItem
            icon={<Activity className="w-3.5 h-3.5 text-emerald-500" />}
            label="检测是否在线"
            onClick={() => {
              const s = contextMenu.site;
              setContextMenu(null);
              handleCheckOne(s);
            }}
          />
          <ContextMenuItem
            icon={<Pencil className="w-3.5 h-3.5" />}
            label="编辑信息"
            onClick={() => {
              const s = contextMenu.site;
              setContextMenu(null);
              setSiteModal({ open: true, site: s });
            }}
          />
          <div className="my-1 border-t border-slate-100 dark:border-white/8" />
          <ContextMenuItem
            icon={<Trash2 className="w-3.5 h-3.5" />}
            label="删除站点"
            danger
            onClick={() => {
              const s = contextMenu.site;
              setContextMenu(null);
              handleDeleteSite(s);
            }}
          />
        </div>
      )}

      {/* Add / Batch / Edit Site Modal */}
      {siteModal.open && (
        <SiteModal
          site={siteModal.site}
          categories={categories}
          defaultCategoryId={selectedCategoryId === 'all' ? null : selectedCategoryId}
          initialUrl={siteModal.initialUrl}
          initialTitle={siteModal.initialTitle}
          initialMode={siteModal.initialMode}
          onClose={() => setSiteModal({ open: false, site: null })}
          onCategoryCreated={(cat) => setCategories((prev) => [...prev, cat])}
          onSaved={(saved, isNew) => {
            setSites((prev) =>
              isNew
                ? [saved, ...prev]
                : prev.map((s) => (s.id === saved.id ? saved : s))
            );
            setSiteModal({ open: false, site: null });
            notify('success', isNew ? `已添加「${saved.title}」` : `已保存「${saved.title}」`);
          }}
          onBatchImported={({ created, skipped, invalid }) => {
            if (created.length > 0) {
              setSites((prev) => [...created, ...prev]);
            }
            setSiteModal({ open: false, site: null });
            notify(
              'success',
              `批量导入完成：新增 ${created.length} 个${
                skipped ? `，跳过 ${skipped} 个重复` : ''
              }${invalid ? `，忽略 ${invalid} 条无效` : ''}`
            );
          }}
          onDeleted={(deletedId, deletedTitle) => {
            setSites((prev) => prev.filter((s) => s.id !== deletedId));
            setSiteModal({ open: false, site: null });
            notify('info', `已删除「${deletedTitle}」`);
          }}
        />
      )}

      {/* Settings Modal */}
      {settingsModal.open && (
        <SettingsModal
          username={user.username}
          sites={sites}
          categories={categories}
          initialTab={settingsModal.initialTab}
          onClose={() => setSettingsModal((s) => ({ ...s, open: false }))}
          onSitesUpdated={(updated) => setSites(updated)}
          onCategoriesUpdated={(updated) => {
            setCategories(updated);
            if (
              selectedCategoryId !== 'all' &&
              !updated.some((c) => c.id === selectedCategoryId)
            ) {
              setSelectedCategoryId('all');
            }
          }}
          onReloadAll={loadWorkspace}
          onLoggedOutAll={() => {
            setSettingsModal((s) => ({ ...s, open: false }));
            setUser(null);
            setSites([]);
            setCategories([]);
          }}
          onNotify={notify}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

function ContextMenuItem({
  icon,
  label,
  danger = false,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left font-medium transition-colors cursor-pointer ${
        danger
          ? 'text-rose-500 hover:bg-rose-500/10'
          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/8'
      }`}
    >
      <span className="shrink-0 opacity-80">{icon}</span>
      <span>{label}</span>
    </button>
  );
}
