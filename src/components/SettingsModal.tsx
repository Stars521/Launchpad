import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  Check,
  Download,
  FolderPlus,
  Loader2,
  LogOut,
  Pencil,
  Shield,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { Category, Site } from '../types';

export type SettingsTabKey = 'categories' | 'backup' | 'security';

interface SettingsModalProps {
  username: string;
  sites: Site[];
  categories: Category[];
  initialTab: SettingsTabKey;
  onClose: () => void;
  onSitesUpdated: (sites: Site[]) => void;
  onCategoriesUpdated: (categories: Category[]) => void;
  onReloadAll: () => void;
  onLoggedOutAll: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function SettingsModal({
  username,
  sites,
  categories,
  initialTab,
  onClose,
  onSitesUpdated,
  onCategoriesUpdated,
  onReloadAll,
  onLoggedOutAll,
  onNotify,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTabKey>(initialTab);

  // Categories
  const [newCatName, setNewCatName] = useState('');
  const [catSaving, setCatSaving] = useState(false);
  const [editingCatId, setEditingCatId] = useState<number | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

  // Check & Backup
  const [checkingAll, setCheckingAll] = useState(false);
  const [exportWithSecrets, setExportWithSecrets] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Security
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdError, setPwdError] = useState('');

  async function handleCheckAll() {
    if (checkingAll || sites.length === 0) return;
    setCheckingAll(true);
    try {
      const { sites: updated } = await api.sites.checkAll();
      onSitesUpdated(updated);
      const on = updated.filter((s) => s.lastStatus === 'online').length;
      const off = updated.filter((s) => s.lastStatus === 'offline').length;
      onNotify('info', `检测完成：${on} 个在线，${off} 个不可达`);
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : '检测失败');
    } finally {
      setCheckingAll(false);
    }
  }

  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    const clean = newCatName.trim();
    if (!clean) return;
    setCatSaving(true);
    try {
      const { category } = await api.categories.create({
        name: clean,
        icon: 'folder',
        color: 'indigo',
      });
      onCategoriesUpdated([...categories, category]);
      setNewCatName('');
      onNotify('success', `已新增分组「${category.name}」`);
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : '创建失败');
    } finally {
      setCatSaving(false);
    }
  }

  async function handleSaveRename(cat: Category) {
    const clean = editingCatName.trim();
    if (!clean || clean === cat.name) {
      setEditingCatId(null);
      return;
    }
    try {
      const { category } = await api.categories.update(cat.id, { name: clean });
      onCategoriesUpdated(categories.map((c) => (c.id === cat.id ? category : c)));
      setEditingCatId(null);
      onNotify('success', `已重命名为「${category.name}」`);
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : '重命名失败');
    }
  }

  async function handleDeleteCategory(cat: Category) {
    if (!window.confirm(`删除分组「${cat.name}」？组内网址不会被删除。`)) return;
    try {
      await api.categories.remove(cat.id);
      onCategoriesUpdated(categories.filter((c) => c.id !== cat.id));
      onSitesUpdated(
        sites.map((s) => (s.categoryId === cat.id ? { ...s, categoryId: null } : s))
      );
      onNotify('info', `已删除分组「${cat.name}」`);
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : '删除失败');
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const payload = await api.backup.exportData(exportWithSecrets);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `launchpad-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('success', '已导出 JSON 备份');
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  }

  async function handleFileImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (
      importMode === 'replace' &&
      !window.confirm('覆盖导入将清空当前全部网址与分组，确认继续？')
    ) {
      return;
    }

    setImporting(true);
    try {
      const json = JSON.parse(await file.text());
      const res = await api.backup.importData(importMode, json);
      onNotify('success', `恢复完成：导入 ${res.sitesImported} 个网址`);
      onReloadAll();
      onClose();
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'JSON 文件格式无效');
    } finally {
      setImporting(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPwdError('');
    if (!currentPassword || !newPassword) {
      setPwdError('请填写完整密码');
      return;
    }
    if (newPassword.length < 6) {
      setPwdError('新密码至少 6 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('两次输入的新密码不一致');
      return;
    }

    setChangingPwd(true);
    try {
      await api.auth.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('success', '密码已更新');
    } catch (err) {
      setPwdError(err instanceof ApiError ? err.message : '修改失败');
    } finally {
      setChangingPwd(false);
    }
  }

  async function handleLogoutAll() {
    if (!window.confirm('确定注销全部已登录设备吗？')) return;
    await api.auth.logoutAll();
    onLoggedOutAll();
  }

  const tabs: Array<{ key: SettingsTabKey; label: string; icon: React.ReactNode }> = [
    { key: 'categories', label: '分组管理', icon: <FolderPlus className="w-3.5 h-3.5" /> },
    { key: 'backup', label: '测活与备份', icon: <Download className="w-3.5 h-3.5" /> },
    { key: 'security', label: '账号安全', icon: <Shield className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-2xl animate-modal-in overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-white/8 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              管理与设置
            </h2>
            <p className="text-[11px] text-slate-400">
              {username} · 共 {sites.length} 个网址
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Tab Bar */}
        <div className="px-5 pt-3.5 flex gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                tab === t.key
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/6'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="p-5">
          {tab === 'categories' && (
            <div className="space-y-4">
              <form onSubmit={handleCreateCategory} className="flex gap-2">
                <input
                  id="new-category-name"
                  type="text"
                  name="categoryName"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="输入新分组名称，如：常用节点"
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <button
                  type="submit"
                  disabled={catSaving || !newCatName.trim()}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  添加
                </button>
              </form>

              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {categories.length === 0 ? (
                  <p className="text-center py-6 text-xs text-slate-400">暂无分组</p>
                ) : (
                  categories.map((cat) => {
                    const count = sites.filter((s) => s.categoryId === cat.id).length;
                    const isEditing = editingCatId === cat.id;
                    return (
                      <div
                        key={cat.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-white/8"
                      >
                        {isEditing ? (
                          <div className="flex-1 flex items-center gap-1.5">
                            <input
                              type="text"
                              autoFocus
                              value={editingCatName}
                              onChange={(e) => setEditingCatName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveRename(cat);
                                } else if (e.key === 'Escape') {
                                  setEditingCatId(null);
                                }
                              }}
                              className="flex-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-500/50 text-sm text-slate-900 dark:text-white focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveRename(cat)}
                              aria-label="保存分组名"
                              className="p-1.5 rounded-lg bg-indigo-500 text-white cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm text-slate-800 dark:text-slate-200 truncate">
                                {cat.name}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400">
                                {count}
                              </span>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCatId(cat.id);
                                  setEditingCatName(cat.name);
                                }}
                                aria-label={`重命名分组 ${cat.name}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500 hover:bg-indigo-500/10 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCategory(cat)}
                                aria-label={`删除分组 ${cat.name}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-3.5">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-white/8 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">
                    批量检测网址状态
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    检测结果将以绿/红圆点显示在图标角标
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCheckAll}
                  disabled={checkingAll || sites.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-medium shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {checkingAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Activity className="w-3.5 h-3.5" />
                  )}
                  <span>{checkingAll ? '检测中...' : '测活'}</span>
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-white/8 space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      导出 JSON 备份
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      保存全部分组和网站清单到本地
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleExport}
                    disabled={exporting}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium shrink-0 cursor-pointer"
                  >
                    {exporting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>导出</span>
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={exportWithSecrets}
                    onChange={(e) => setExportWithSecrets(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-indigo-500"
                  />
                  <span>导出时包含各站点账号密码（明文 JSON，请妥善保管）</span>
                </label>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-white/8 space-y-3">
                <div className="flex items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                      className="accent-indigo-500"
                    />
                    <span>合并导入（自动去重）</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-rose-500 cursor-pointer">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                      className="accent-rose-500"
                    />
                    <span>覆盖现有数据</span>
                  </label>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileImport}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importing}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-white/15 hover:border-indigo-500 text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors cursor-pointer"
                >
                  {importing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>选择 JSON 文件导入</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-4">
              <form onSubmit={handleChangePassword} className="space-y-2.5">
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  value={username}
                  readOnly
                  className="hidden"
                />
                {pwdError && (
                  <div className="px-3 py-2 rounded-xl bg-rose-500/10 text-xs text-rose-500">
                    {pwdError}
                  </div>
                )}
                <input
                  id="sec-current-password"
                  type="password"
                  name="currentPassword"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="当前密码"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <input
                  id="sec-new-password"
                  type="password"
                  name="newPassword"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="新密码（至少 6 位）"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <input
                  id="sec-confirm-password"
                  type="password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="确认新密码"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <button
                  type="submit"
                  disabled={changingPwd}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  {changingPwd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>更新密码</span>
                </button>
              </form>

              <div className="pt-3.5 border-t border-slate-100 dark:border-white/8 flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  撤销所有设备的登录凭证
                </span>
                <button
                  type="button"
                  onClick={handleLogoutAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 text-xs font-medium cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>全部下线</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
