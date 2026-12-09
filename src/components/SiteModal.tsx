import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  KeyRound,
  Loader2,
  Pin,
  Trash2,
  User,
  Wand2,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { copyToClipboard } from '../lib/clipboard';
import {
  ACCENT_COLOR_LIST,
  LUCIDE_ICON_LIST,
  LUCIDE_ICON_MAP,
  SmartSiteIcon,
} from '../lib/icons';
import { looksLikeUrl, suggestTitleFromUrl } from '../lib/search';
import type { Category, IconType, Site } from '../types';

interface SiteModalProps {
  site: Site | null;
  categories: Category[];
  defaultCategoryId: number | null;
  initialUrl?: string;
  initialTitle?: string;
  initialMode?: 'single' | 'batch';
  onClose: () => void;
  onCategoryCreated: (category: Category) => void;
  onSaved: (site: Site, isNew: boolean) => void;
  onBatchImported: (result: { created: Site[]; skipped: number; invalid: number }) => void;
  onDeleted: (id: number, title: string) => void;
}

export function SiteModal({
  site,
  categories,
  defaultCategoryId,
  initialUrl = '',
  initialTitle = '',
  initialMode = 'single',
  onClose,
  onCategoryCreated,
  onSaved,
  onBatchImported,
  onDeleted,
}: SiteModalProps) {
  const isEdit = Boolean(site);
  const [mode, setMode] = useState<'single' | 'batch'>(isEdit ? 'single' : initialMode);

  // Single mode state
  const [url, setUrl] = useState(site?.url || initialUrl);
  const [title, setTitle] = useState(
    site?.title || initialTitle || (initialUrl ? suggestTitleFromUrl(initialUrl) : '')
  );
  const titleEditedRef = useRef(Boolean(site?.title || initialTitle));
  const [description, setDescription] = useState(site?.description || '');
  const [categoryId, setCategoryId] = useState<number | null>(
    site ? site.categoryId : defaultCategoryId
  );
  const [iconType, setIconType] = useState<IconType>(site?.iconType || 'auto');
  const [iconValue, setIconValue] = useState(site?.iconValue || '');
  const [accentColor, setAccentColor] = useState(site?.accentColor || 'indigo');
  const [pinned, setPinned] = useState(site?.pinned ?? false);
  const [loginUsername, setLoginUsername] = useState(site?.loginUsername || '');
  const [loginPassword, setLoginPassword] = useState(site?.loginPassword || '');
  const [autoCopyPassword, setAutoCopyPassword] = useState(site?.autoCopyPassword ?? true);
  const [showLoginPwd, setShowLoginPwd] = useState(false);
  const [copiedField, setCopiedField] = useState<'user' | 'pass' | null>(null);

  // Inline new category
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [catLoading, setCatLoading] = useState(false);

  // Batch mode state
  const [batchText, setBatchText] = useState('');
  const [batchCatId, setBatchCatId] = useState<number | null>(defaultCategoryId);

  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  // Auto-recognize when modal opens with an initialUrl
  useEffect(() => {
    if (!isEdit && initialUrl && looksLikeUrl(initialUrl)) {
      runAutoFetch(initialUrl, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runAutoFetch(targetUrl: string, showErrors: boolean) {
    const clean = targetUrl.trim();
    if (!clean) return;
    setFetchingMeta(true);
    try {
      const { meta } = await api.meta.fetch(clean);
      setUrl(meta.url);
      if (!titleEditedRef.current && meta.title) {
        setTitle(meta.title);
      }
      if (!description.trim() && meta.description) {
        setDescription(meta.description);
      }
      if (meta.faviconUrl && iconType === 'auto') {
        setIconValue(meta.faviconUrl);
      }
    } catch (err) {
      if (showErrors) {
        setError(err instanceof ApiError ? err.message : '无法解析网址');
      }
    } finally {
      setFetchingMeta(false);
    }
  }

  function handleUrlPaste(e: ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text');
    if (!pasted) return;

    // Multi-line paste -> seamlessly switch to Batch Import
    const lines = pasted
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!isEdit && lines.length > 1) {
      e.preventDefault();
      setBatchText(pasted.trim());
      setBatchCatId(categoryId);
      setMode('batch');
      setError('');
      return;
    }

    // Single URL paste -> instant smart title + background metadata fetch
    if (!isEdit && looksLikeUrl(pasted)) {
      if (!titleEditedRef.current) {
        const quick = suggestTitleFromUrl(pasted);
        if (quick) setTitle(quick);
      }
      setTimeout(() => {
        runAutoFetch(pasted, false);
      }, 40);
    }
  }

  async function handleInlineCreateCategory() {
    const clean = newCatName.trim();
    if (!clean) {
      setCreatingCat(false);
      return;
    }
    setCatLoading(true);
    try {
      const { category } = await api.categories.create({
        name: clean,
        icon: 'folder',
        color: 'indigo',
      });
      onCategoryCreated(category);
      if (mode === 'single') setCategoryId(category.id);
      else setBatchCatId(category.id);
      setNewCatName('');
      setCreatingCat(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '创建分组失败');
    } finally {
      setCatLoading(false);
    }
  }

  async function handleSubmitSingle(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!url.trim()) {
      setError('请输入网址');
      return;
    }

    setSaving(true);
    try {
      // Auto-commit pending inline category name if user didn't click the check button first
      let targetCategoryId = categoryId;
      if (creatingCat && newCatName.trim()) {
        const { category } = await api.categories.create({
          name: newCatName.trim(),
          icon: 'folder',
          color: 'indigo',
        });
        onCategoryCreated(category);
        targetCategoryId = category.id;
        setCategoryId(category.id);
        setNewCatName('');
        setCreatingCat(false);
      }

      const payload = {
        url: url.trim(),
        title: title.trim(),
        description: description.trim(),
        categoryId: targetCategoryId,
        tags: site?.tags || [],
        iconType,
        iconValue: iconValue.trim(),
        accentColor,
        pinned,
        openInNewTab: true,
        loginUsername: loginUsername.trim(),
        loginPassword,
        autoCopyPassword: loginPassword ? autoCopyPassword : false,
      };
      const res =
        isEdit && site
          ? await api.sites.update(site.id, payload)
          : await api.sites.create(payload);
      onSaved(res.site, !isEdit);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error && err.message
            ? `保存失败：${err.message}`
            : '保存失败，请检查网络连接'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitBatch(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!batchText.trim()) {
      setError('请粘贴至少一个网址');
      return;
    }

    setSaving(true);
    try {
      const res = await api.sites.batchImport({
        text: batchText,
        categoryId: batchCatId,
        tags: [],
      });
      onBatchImported(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '批量导入失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!site) return;
    if (!window.confirm(`确定删除「${site.title}」吗？`)) return;
    setDeleting(true);
    try {
      await api.sites.remove(site.id);
      onDeleted(site.id, site.title);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '删除失败');
      setDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-md max-h-[92vh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-2xl animate-modal-in overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-white/8 flex items-center justify-between">
          {isEdit ? (
            <div className="flex items-center gap-3">
              <SmartSiteIcon
                site={{
                  title: title || '站点',
                  url: url.trim(),
                  iconType,
                  iconValue,
                  accentColor,
                }}
                size="sm"
              />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                编辑网址
              </h2>
            </div>
          ) : (
            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/6">
              <button
                type="button"
                onClick={() => {
                  setMode('single');
                  setError('');
                }}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  mode === 'single'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                添加网址
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('batch');
                  setError('');
                }}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  mode === 'batch'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                批量粘贴
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'single' ? (
          <form onSubmit={handleSubmitSingle} className="overflow-y-auto p-5 space-y-4">
            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-600 dark:text-rose-300">
                {error}
              </div>
            )}

            {/* URL */}
            <div>
              <label
                htmlFor="site-url"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
              >
                网址（支持直接粘贴多行自动批量导入）
              </label>
              <div className="flex gap-2">
                <input
                  id="site-url"
                  name="url"
                  type="text"
                  autoFocus={!isEdit}
                  value={url}
                  onPaste={handleUrlPaste}
                  onChange={(e) => {
                    const nextUrl = e.target.value;
                    setUrl(nextUrl);
                    if (!isEdit && !titleEditedRef.current) {
                      setTitle(suggestTitleFromUrl(nextUrl));
                    }
                  }}
                  placeholder="https://panel.example.com/"
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-sm font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <button
                  type="button"
                  onClick={() => runAutoFetch(url, true)}
                  disabled={fetchingMeta || !url.trim()}
                  title="自动识别网页标题与图标"
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/8 hover:bg-indigo-500/12 text-slate-700 dark:text-slate-200 hover:text-indigo-500 text-xs font-medium transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {fetchingMeta ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>识别</span>
                </button>
              </div>
            </div>

            {/* Title + Category */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="site-title"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                >
                  名称
                </label>
                <input
                  id="site-title"
                  name="title"
                  type="text"
                  value={title}
                  onChange={(e) => {
                    titleEditedRef.current = Boolean(e.target.value.trim());
                    setTitle(e.target.value);
                  }}
                  placeholder="留空自动生成"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>

              <div>
                <label
                  htmlFor="site-category"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                >
                  分组
                </label>
                {creatingCat ? (
                  <div className="flex gap-1">
                    <input
                      type="text"
                      autoFocus
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleInlineCreateCategory();
                        } else if (e.key === 'Escape') {
                          setCreatingCat(false);
                        }
                      }}
                      placeholder="新分组名"
                      className="w-full min-w-0 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-indigo-500/50 text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleInlineCreateCategory}
                      disabled={catLoading}
                      aria-label="确认创建分组"
                      className="px-2 rounded-xl bg-indigo-500 text-white shrink-0 cursor-pointer"
                    >
                      {catLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-1.5">
                    <select
                      id="site-category"
                      name="categoryId"
                      value={categoryId ?? ''}
                      onChange={(e) =>
                        setCategoryId(e.target.value ? Number(e.target.value) : null)
                      }
                      className="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    >
                      <option value="">不分组</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setCreatingCat(true)}
                      title="新建分组"
                      aria-label="新建分组"
                      className="px-2.5 rounded-xl bg-slate-100 dark:bg-white/8 hover:bg-indigo-500/12 text-slate-500 hover:text-indigo-500 shrink-0 transition-colors cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Note */}
            <div>
              <label
                htmlFor="site-desc"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
              >
                备注（可选）
              </label>
              <input
                id="site-desc"
                name="description"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="如：香港中转 / 监控后台"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            {/* Optional Login Credentials (encrypted at rest) */}
            <div className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-slate-950/55 border border-slate-200/75 dark:border-white/8 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
                  <span>登录凭证（可选，支持仅填密码）</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="site-login-username"
                    name="siteLoginUsername"
                    type="text"
                    autoComplete="off"
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    placeholder="登录账号（无账号可留空）"
                    className={`w-full pl-8 ${
                      loginUsername ? 'pr-8' : 'pr-3'
                    } py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40`}
                  />
                  {loginUsername && (
                    <button
                      type="button"
                      title="复制账号"
                      aria-label="复制账号"
                      onClick={() => {
                        copyToClipboard(loginUsername).then((ok) => {
                          if (ok) {
                            setCopiedField('user');
                            setTimeout(() => setCopiedField(null), 1400);
                          }
                        });
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-indigo-500 cursor-pointer"
                    >
                      {copiedField === 'user' ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  )}
                </div>

                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="site-login-password"
                    name="siteLoginPassword"
                    type={showLoginPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={loginPassword}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (!loginPassword && next) {
                        setAutoCopyPassword(true);
                      }
                      setLoginPassword(next);
                    }}
                    placeholder="登录密码 / 访问密钥"
                    className={`w-full pl-8 ${
                      loginPassword ? 'pr-14' : 'pr-8'
                    } py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40`}
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                    {loginPassword && (
                      <button
                        type="button"
                        title="复制密码"
                        aria-label="复制密码"
                        onClick={() => {
                          copyToClipboard(loginPassword).then((ok) => {
                            if (ok) {
                              setCopiedField('pass');
                              setTimeout(() => setCopiedField(null), 1400);
                            }
                          });
                        }}
                        className="p-1 text-slate-400 hover:text-indigo-500 cursor-pointer"
                      >
                        {copiedField === 'pass' ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      title={showLoginPwd ? '隐藏密码' : '显示密码'}
                      aria-label={showLoginPwd ? '隐藏密码' : '显示密码'}
                      onClick={() => setShowLoginPwd((v) => !v)}
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showLoginPwd ? (
                        <EyeOff className="w-3 h-3" />
                      ) : (
                        <Eye className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {loginPassword && (
                <label className="inline-flex items-center gap-2 text-[11.5px] text-slate-600 dark:text-slate-300 cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={autoCopyPassword}
                    onChange={(e) => setAutoCopyPassword(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-indigo-500"
                  />
                  <span>点击打开网站时自动复制密码到剪贴板（过去可直接粘贴）</span>
                </label>
              )}
            </div>

            {/* Compact Icon & Color Picker */}
            <div className="space-y-2.5 pt-0.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-white/6">
                  {(
                    [
                      { key: 'auto', label: '自动' },
                      { key: 'lucide', label: '图标' },
                      { key: 'monogram', label: '文字' },
                      { key: 'custom', label: '自定义' },
                    ] as const
                  ).map(({ key, label }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setIconType(key);
                        if (key === 'lucide' && !LUCIDE_ICON_MAP[iconValue]) {
                          setIconValue('server');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                        iconType === key
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  {ACCENT_COLOR_LIST.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      title={c.label}
                      aria-label={c.label}
                      onClick={() => setAccentColor(c.key)}
                      className={`w-4 h-4 rounded-full bg-gradient-to-br ${c.gradient} transition-transform cursor-pointer ${
                        accentColor === c.key
                          ? 'scale-120 ring-2 ring-offset-2 ring-indigo-500 dark:ring-offset-slate-900'
                          : 'opacity-70 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {iconType === 'lucide' && (
                <div className="grid grid-cols-7 gap-1.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-white/8">
                  {LUCIDE_ICON_LIST.slice(0, 21).map(({ key, label }) => {
                    const Icon = LUCIDE_ICON_MAP[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        title={label}
                        onClick={() => setIconValue(key)}
                        className={`p-2 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                          iconValue === key
                            ? 'bg-indigo-500 text-white'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/8'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              )}

              {iconType === 'monogram' && (
                <input
                  type="text"
                  name="iconMonogram"
                  value={iconValue}
                  onChange={(e) => setIconValue(e.target.value)}
                  maxLength={4}
                  placeholder="输入 1-2 个字或 Emoji（留空自动取首字母）"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              )}

              {iconType === 'custom' && (
                <input
                  type="text"
                  name="iconCustomUrl"
                  value={iconValue}
                  onChange={(e) => setIconValue(e.target.value)}
                  placeholder="输入自定义图片 URL（如 https://.../logo.png）"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              )}
            </div>

            {/* Footer */}
            <div className="pt-3 border-t border-slate-100 dark:border-white/8 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {isEdit && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={deleting}
                    className="inline-flex items-center gap-1 text-xs font-medium text-rose-500 hover:text-rose-400 px-2 py-1.5 rounded-lg hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>删除</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPinned((p) => !p)}
                  className={`inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                    pinned
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/6'
                  }`}
                >
                  <Pin className={`w-3.5 h-3.5 ${pinned ? 'fill-amber-500/30' : ''}`} />
                  <span>{pinned ? '已置顶' : '置顶'}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-white/8 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 text-xs font-medium disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isEdit ? '保存' : '添加'}</span>
                </button>
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmitBatch} className="p-5 space-y-4">
            {error && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-600 dark:text-rose-300">
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="modal-batch-urls"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
              >
                每行一条网址（也支持 <code className="text-indigo-500">名称 | 网址</code>，自动去重）
              </label>
              <textarea
                id="modal-batch-urls"
                name="batchUrls"
                rows={7}
                autoFocus
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                placeholder={`https://panel.example.com/\nhttps://status.example.com/\n内部文档 | https://docs.example.com/`}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="导入目标分组"
                  value={batchCatId ?? ''}
                  onChange={(e) =>
                    setBatchCatId(e.target.value ? Number(e.target.value) : null)
                  }
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="">不分组</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-white/8 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving || !batchText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>批量导入</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
