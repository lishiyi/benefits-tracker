import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileJson,
  HelpCircle,
  Loader2,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  applyAppUpdate,
  checkForAppUpdate,
  getAppUpdateState,
  subscribeAppUpdateState,
  type AppUpdateState,
} from '../pwa/registerSw';
import {
  buildBackupFilename,
  serializeAppDataForBackup,
  summarizeAppData,
  validateAppDataBackup,
  type AppDataSummary,
} from '../storage/backupValidator';
import { useAppStore } from '../store/useAppStore';
import {
  GIST_CONFIG_STORAGE_KEY,
  GIST_DATA_FILENAME,
  clearGistConfig,
  createPrivateGist,
  loadGistConfig,
  pullFromGist,
  pushToGist,
  saveGistConfig,
  type GistSyncConfig,
  type SyncConflictEvaluation,
} from '../sync/gistSync';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../types/models';
import { formatTimestamp } from '../utils/formatters';
import { BackupImportModal } from './BackupImportModal';
import { ConfirmDialog } from './ConfirmDialog';
import { SyncConflictModal } from './SyncConflictModal';

interface PendingImportState {
  data: AppData;
  summary: AppDataSummary;
  sourceLabel: string;
  migrated: boolean;
}

interface PendingConflictState {
  conflict: SyncConflictEvaluation;
  remoteData: AppData;
  htmlUrl?: string;
}

interface StatusBanner {
  tone: 'success' | 'info' | 'error';
  message: string;
}

function triggerJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getSyncDirectionLabel(direction?: GistSyncConfig['lastSyncedDirection']): string {
  switch (direction) {
    case 'pull':
      return '云端拉取';
    case 'push':
      return '本地推送';
    case 'create':
      return '创建私有 Gist';
    default:
      return '同步';
  }
}

export function SettingsView() {
  const { data, isDemoDataLoaded, replaceAppData, loadDemoData, clearAllData, syncPresetBenefits } =
    useAppStore();
  const currentSummary = useMemo(() => summarizeAppData(data), [data]);

  // --- GitHub Gist Sync state (strictly isolated from AppData) ---
  const [gistConfig, setGistConfig] = useState<GistSyncConfig>(() => loadGistConfig());
  const [showToken, setShowToken] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [syncBusy, setSyncBusy] = useState<'create' | 'pull' | 'push' | 'resolve' | null>(null);
  const [syncBanner, setSyncBanner] = useState<StatusBanner | null>(null);
  const [pendingConflict, setPendingConflict] = useState<PendingConflictState | null>(null);

  // --- Local JSON Backup & Restore state ---
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteJson, setPasteJson] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [backupBanner, setBackupBanner] = useState<StatusBanner | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImportState | null>(null);

  // --- Reset / Clear confirmation ---
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // --- PWA App Version & Auto-Update state ---
  const [updateState, setUpdateState] = useState<AppUpdateState>(getAppUpdateState);
  const [presetSyncMessage, setPresetSyncMessage] = useState<string | null>(null);
  useEffect(() => {
    return subscribeAppUpdateState(setUpdateState);
  }, []);

  const persistGistConfig = (next: GistSyncConfig) => {
    setGistConfig(next);
    saveGistConfig(next);
  };

  const handleTokenChange = (value: string) => {
    const next: GistSyncConfig = { ...gistConfig, token: value };
    setGistConfig(next);
    saveGistConfig(next);
    if (syncBanner) setSyncBanner(null);
  };

  const handleGistIdChange = (value: string) => {
    const next: GistSyncConfig = { ...gistConfig, gistId: value };
    setGistConfig(next);
    saveGistConfig(next);
    if (syncBanner) setSyncBanner(null);
  };

  const handleClearGistCredentials = () => {
    clearGistConfig();
    setGistConfig({ token: '', gistId: '' });
    setSyncBanner({ tone: 'info', message: '已清除本机保存的 GitHub Token 与 Gist ID。' });
  };

  const handleCreatePrivateGist = async () => {
    if (!gistConfig.token.trim()) {
      setSyncBanner({ tone: 'error', message: '请先填写 GitHub Personal Access Token（仅需 gist 权限）。' });
      return;
    }
    setSyncBusy('create');
    setSyncBanner(null);
    const result = await createPrivateGist(gistConfig.token, data);
    setSyncBusy(null);

    if (!result.ok) {
      setSyncBanner({ tone: 'error', message: result.error });
      return;
    }

    const updatedConfig: GistSyncConfig = {
      token: gistConfig.token.trim(),
      gistId: result.gistId,
      lastSyncedAt: result.syncedAt,
      lastSyncedDirection: 'create',
    };
    persistGistConfig(updatedConfig);
    setSyncBanner({
      tone: 'success',
      message: `已自动创建私有 Gist（${result.gistId}）并上传当前数据，已在本地保存 Gist ID。`,
    });
  };

  const handlePull = async () => {
    setSyncBusy('pull');
    setSyncBanner(null);
    const result = await pullFromGist(gistConfig, data);
    setSyncBusy(null);

    if (result.status === 'error') {
      setSyncBanner({ tone: 'error', message: result.error });
      return;
    }
    if (result.status === 'conflict') {
      setPendingConflict({
        conflict: result.conflict,
        remoteData: result.remoteData,
        htmlUrl: result.htmlUrl,
      });
      return;
    }

    replaceAppData(result.data);
    persistGistConfig({
      ...gistConfig,
      lastSyncedAt: result.syncedAt,
      lastSyncedDirection: 'pull',
    });
    setSyncBanner({
      tone: result.status === 'in-sync' ? 'info' : 'success',
      message:
        result.status === 'in-sync'
          ? '本地与云端数据已完全一致，无需更新。'
          : `已从云端拉取最新数据（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
    });
  };

  const handlePush = async () => {
    setSyncBusy('push');
    setSyncBanner(null);
    const result = await pushToGist(gistConfig, data);
    setSyncBusy(null);

    if (result.status === 'error') {
      setSyncBanner({ tone: 'error', message: result.error });
      return;
    }
    if (result.status === 'conflict') {
      setPendingConflict({
        conflict: result.conflict,
        remoteData: result.remoteData,
        htmlUrl: result.htmlUrl,
      });
      return;
    }

    persistGistConfig({
      ...gistConfig,
      lastSyncedAt: result.syncedAt,
      lastSyncedDirection: 'push',
    });
    setSyncBanner({
      tone: result.status === 'in-sync' ? 'info' : 'success',
      message:
        result.status === 'in-sync'
          ? '本地与云端数据已完全一致，无需推送。'
          : `已安全推送至私有 Gist（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
    });
  };

  const handleResolveUseRemote = () => {
    if (!pendingConflict) return;
    const syncedAt = new Date().toISOString();
    const remoteSummary = summarizeAppData(pendingConflict.remoteData);
    replaceAppData(pendingConflict.remoteData);
    persistGistConfig({
      ...gistConfig,
      lastSyncedAt: syncedAt,
      lastSyncedDirection: 'pull',
    });
    setPendingConflict(null);
    setSyncBanner({
      tone: 'success',
      message: `已使用云端数据覆盖本地（${remoteSummary.cardCount} 张卡、${remoteSummary.benefitCount} 条福利、${remoteSummary.voucherCount} 张卡券）。`,
    });
  };

  const handleResolveForcePushLocal = async () => {
    if (!pendingConflict) return;
    setSyncBusy('resolve');
    const result = await pushToGist(gistConfig, data, { force: true });
    setSyncBusy(null);

    if (result.status === 'error') {
      setPendingConflict(null);
      setSyncBanner({ tone: 'error', message: result.error });
      return;
    }
    if (result.status === 'pushed' || result.status === 'in-sync') {
      persistGistConfig({
        ...gistConfig,
        lastSyncedAt: result.syncedAt,
        lastSyncedDirection: 'push',
      });
      setPendingConflict(null);
      setSyncBanner({
        tone: 'success',
        message: `已使用本地数据强制覆盖云端 Gist（${result.summary.cardCount} 张卡、${result.summary.benefitCount} 条福利、${result.summary.voucherCount} 张卡券）。`,
      });
    }
  };

  // --- Local JSON Export / Import ---
  const handleExportJson = () => {
    const filename = buildBackupFilename(new Date());
    const content = serializeAppDataForBackup(data);
    triggerJsonDownload(filename, content);
    setBackupBanner({
      tone: 'success',
      message: `已导出备份文件 ${filename}（不含任何同步 Token 或凭证）。`,
    });
  };

  const validateAndPreviewImport = (rawJson: string, sourceLabel: string) => {
    setImportErrors([]);
    setBackupBanner(null);

    const result = validateAppDataBackup(rawJson);
    if (!result.ok) {
      setImportErrors(result.errors);
      return;
    }

    setPendingImport({
      data: result.data,
      summary: result.summary,
      sourceLabel,
      migrated: result.migrated,
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset input so selecting the same file again still triggers onChange.
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      validateAndPreviewImport(content, file.name);
    };
    reader.onerror = () => {
      setImportErrors(['读取本地文件失败，请重试或改用粘贴 JSON 文本。']);
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    replaceAppData(pendingImport.data);
    setBackupBanner({
      tone: 'success',
      message: `恢复成功！已导入 ${pendingImport.summary.cardCount} 张卡、${pendingImport.summary.benefitCount} 条福利、${pendingImport.summary.voucherCount} 张卡券。`,
    });
    setPasteJson('');
    setImportErrors([]);
    setPendingImport(null);
  };

  const trimmedGistId = gistConfig.gistId.trim();
  const hasToken = gistConfig.token.trim().length > 0;

  return (
    <div className="space-y-5">
      {/* Header & Local Data Snapshot */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-base font-semibold text-slate-900 dark:text-white sm:text-lg">
              设置与多端同步
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              本地存储 Schema v{CURRENT_SCHEMA_VERSION} · 最近修改：{formatTimestamp(data.lastModified)}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            纯前端本地优先
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">信用卡</p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {currentSummary.cardCount}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">周期福利</p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {currentSummary.benefitCount}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">核销记录</p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {currentSummary.benefitRecordCount}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/50">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">一次性卡券</p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums dark:text-white">
              {currentSummary.voucherCount}
            </p>
          </div>
        </div>
      </section>

      {/* Section 1: GitHub Private Gist Bidirectional Sync */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Cloud className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
                GitHub Private Gist 双向同步
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                通过私有 Gist（{GIST_DATA_FILENAME}）在多设备间安全同步，推送/拉取前自动防冲突检测
              </p>
            </div>
          </div>

          {gistConfig.lastSyncedAt && (
            <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              上次{getSyncDirectionLabel(gistConfig.lastSyncedDirection)}：
              {formatTimestamp(gistConfig.lastSyncedAt)}
            </span>
          )}
        </div>

        {/* Credential isolation security note */}
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-slate-200/90 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <p className="leading-relaxed">
            Token 与 Gist ID 独立保存在本机浏览器的{' '}
            <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] dark:bg-slate-700">
              {GIST_CONFIG_STORAGE_KEY}
            </code>{' '}
            中，<strong>绝不包含</strong>在导出的 JSON 备份或上传至 Gist 的数据文件里。
          </p>
        </div>

        {/* Form Fields */}
        <div className="mt-4 space-y-3.5">
          <div>
            <label
              htmlFor="gist-token-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              GitHub Personal Access Token（仅需 <code className="font-mono">gist</code> 权限）
            </label>
            <div className="relative mt-1">
              <input
                id="gist-token-input"
                type={showToken ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                value={gistConfig.token}
                onChange={(e) => handleTokenChange(e.target.value)}
                placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-3 pr-10 font-mono text-sm text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300"
              />
              <button
                type="button"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? '隐藏 Token' : '显示 Token'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="gist-id-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Private Gist ID
              </label>
              {trimmedGistId && (
                <a
                  href={`https://gist.github.com/${encodeURIComponent(trimmedGistId)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                >
                  在 GitHub 查看
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
            <input
              id="gist-id-input"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={gistConfig.gistId}
              onChange={(e) => handleGistIdChange(e.target.value)}
              placeholder="首次使用可留空，点击下方「自动创建私有 Gist」自动生成"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300"
            />
          </div>
        </div>

        {/* Sync Action Buttons */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!trimmedGistId && (
            <button
              type="button"
              disabled={!hasToken || syncBusy !== null}
              onClick={handleCreatePrivateGist}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:text-sm"
            >
              {syncBusy === 'create' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
              )}
              自动创建私有 Gist
            </button>
          )}

          <button
            type="button"
            disabled={!hasToken || !trimmedGistId || syncBusy !== null}
            onClick={handlePull}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 sm:text-sm"
          >
            {syncBusy === 'pull' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CloudDownload className="h-4 w-4" aria-hidden="true" />
            )}
            拉取（Pull）
          </button>

          <button
            type="button"
            disabled={!hasToken || !trimmedGistId || syncBusy !== null}
            onClick={handlePush}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:text-sm"
          >
            {syncBusy === 'push' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CloudUpload className="h-4 w-4" aria-hidden="true" />
            )}
            推送（Push）
          </button>

          {(hasToken || trimmedGistId) && (
            <button
              type="button"
              disabled={syncBusy !== null}
              onClick={handleClearGistCredentials}
              className="ml-auto inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-45 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              清除本机凭证
            </button>
          )}
        </div>

        {/* Sync Status Banner */}
        {syncBanner && (
          <div
            role="status"
            className={`mt-3.5 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              syncBanner.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                : syncBanner.tone === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200'
            }`}
          >
            {syncBanner.tone === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <p className="leading-relaxed">{syncBanner.message}</p>
          </div>
        )}

        {/* 3-Step GitHub Token Guide Accordion */}
        <div className="mt-4 rounded-xl border border-slate-200/80 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowGuide((prev) => !prev)}
            aria-expanded={showGuide}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            <span className="inline-flex items-center gap-1.5">
              <HelpCircle className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              3 步申请仅含 gist 权限的 GitHub Token 指引
            </span>
            {showGuide ? (
              <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
            )}
          </button>

          {showGuide && (
            <ol className="space-y-2 border-t border-slate-200/80 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300">
              <li>
                <strong className="text-slate-900 dark:text-white">第 1 步：</strong>
                登录 GitHub，进入{' '}
                <a
                  href="https://github.com/settings/tokens/new?scopes=gist&description=CardPerk%20Sync"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-slate-900 underline decoration-slate-400 underline-offset-2 hover:decoration-slate-900 dark:text-white"
                >
                  Settings → Developer settings → Personal access tokens → Tokens (classic)
                </a>{' '}
                点击「Generate new token」。
              </li>
              <li>
                <strong className="text-slate-900 dark:text-white">第 2 步：</strong>
                填写备注（如 <code className="font-mono">CardPerk Sync</code>），
                <strong>只勾选 <code className="font-mono">gist</code> 权限</strong>
                （不要勾选 repo 等其他权限），然后点击页面底部的「Generate token」。
              </li>
              <li>
                <strong className="text-slate-900 dark:text-white">第 3 步：</strong>
                复制生成的 Token 粘贴到上方输入框；首次配置可留空 Gist ID 点击「自动创建私有 Gist」。在另一台设备只需填入相同的 Token 与 Gist ID 即可拉取或推送。
              </li>
            </ol>
          )}
        </div>
      </section>

      {/* Section 2: Local JSON Backup & Restore */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <FileJson className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
              本地 JSON 备份与恢复
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              导出带日期戳的纯数据备份文件，或通过文件/文本进行严格校验后恢复
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:text-sm"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            导出 JSON 备份
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 sm:text-sm"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            上传 JSON 文件恢复
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {/* Paste JSON Text Area */}
        <div className="mt-4 space-y-2">
          <label
            htmlFor="backup-paste-textarea"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            或直接粘贴 JSON 备份文本
          </label>
          <textarea
            id="backup-paste-textarea"
            rows={4}
            spellCheck={false}
            value={pasteJson}
            onChange={(e) => {
              setPasteJson(e.target.value);
              if (importErrors.length > 0) setImportErrors([]);
            }}
            placeholder='{"schemaVersion": 1, "lastModified": "...", "cards": [...], ...}'
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-slate-300"
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={pasteJson.trim().length === 0}
              onClick={() => validateAndPreviewImport(pasteJson, '粘贴的 JSON 文本')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              校验并预览恢复
            </button>
          </div>
        </div>

        {/* Validation Errors */}
        {importErrors.length > 0 && (
          <div
            role="alert"
            className="mt-3.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              Schema 校验未通过，已拦截导入（本地数据未受影响）：
            </div>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              {importErrors.map((errMsg, index) => (
                <li key={index}>{errMsg}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Backup Success/Info Banner */}
        {backupBanner && (
          <div
            role="status"
            className="mt-3.5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">{backupBanner.message}</p>
          </div>
        )}
      </section>

      {/* Section 3: App Version & Automatic PWA Updates */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <RefreshCw className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                应用版本与自动更新
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                支持 iPhone 主屏幕 PWA 切回前台自动检测增量更新，无需重新添加到主屏幕
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const res = syncPresetBenefits();
                if (res.changed) {
                  setPresetSyncMessage(
                    `已同步 ${res.cardDetails.length} 张卡片（新增 ${res.totalAdded} · 更新 ${res.totalUpdated} · 移除 ${res.totalRemoved}）`,
                  );
                } else {
                  setPresetSyncMessage('已添加的模板卡福利均为最新版本');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              同步模板福利
            </button>

            {updateState.status === 'ready' ? (
              <button
                type="button"
                onClick={() => void applyAppUpdate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                立即应用新版
              </button>
            ) : (
              <button
                type="button"
                disabled={updateState.status === 'checking' || updateState.status === 'updating'}
                onClick={() => void checkForAppUpdate({ manual: true, allowAutoReload: false })}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    updateState.status === 'checking' || updateState.status === 'updating'
                      ? 'animate-spin'
                      : ''
                  }`}
                  aria-hidden="true"
                />
                {updateState.status === 'checking'
                  ? '检查中...'
                  : updateState.status === 'updating'
                    ? '预下载增量...'
                    : '检查更新'}
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
          <span>
            当前构建：<code className="font-mono text-slate-700 dark:text-slate-300">{updateState.currentBuildId}</code>
          </span>
          {updateState.currentBuiltAt && (
            <span>构建时间：{formatTimestamp(updateState.currentBuiltAt)}</span>
          )}
          {updateState.status === 'up-to-date' && updateState.lastCheckedAt && (
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              已是最新版本
            </span>
          )}
          {updateState.status === 'ready' && updateState.remoteManifest && (
            <span className="font-medium text-sky-600 dark:text-sky-400">
              发现新版本 {updateState.remoteManifest.buildId}，增量资源已就绪
            </span>
          )}
          {presetSyncMessage && (
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              {presetSyncMessage}
            </span>
          )}
        </div>
      </section>

      {/* Section 4: Demo Data & Local Reset */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Database className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                演示数据与本地重置
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                可一键载入虚构演示数据进行体验，或清空当前浏览器的全部卡片与卡券
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {currentSummary.cardCount === 0 && currentSummary.voucherCount === 0 ? (
              <button
                type="button"
                onClick={loadDemoData}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                加载演示数据
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {isDemoDataLoaded ? '清空演示数据' : '清空本地数据'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Modals */}
      <BackupImportModal
        open={pendingImport !== null}
        incomingSummary={pendingImport?.summary ?? null}
        currentSummary={currentSummary}
        sourceLabel={pendingImport?.sourceLabel}
        migrated={pendingImport?.migrated}
        onConfirm={handleConfirmImport}
        onCancel={() => setPendingImport(null)}
      />

      <SyncConflictModal
        open={pendingConflict !== null}
        conflict={pendingConflict?.conflict ?? null}
        busy={syncBusy === 'resolve'}
        onUseRemote={handleResolveUseRemote}
        onForcePushLocal={handleResolveForcePushLocal}
        onCancel={() => setPendingConflict(null)}
      />

      <ConfirmDialog
        open={confirmClearOpen}
        title={isDemoDataLoaded ? '清空演示数据？' : '清空全部本地数据？'}
        description="清空后当前浏览器的所有卡片、周期福利、核销记录和卡券都将被移除（不会删除你的 GitHub Gist 凭证或云端备份）。建议先导出 JSON 备份。"
        confirmLabel="确认清空"
        onConfirm={() => {
          clearAllData();
          setConfirmClearOpen(false);
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
