import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPlus, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { AppShell, type NavTab } from './components/AppShell';
import { CardsView } from './components/CardsView';
import { DashboardView } from './components/DashboardView';
import { IcsExportModal } from './components/IcsExportModal';
import { SettingsView } from './components/SettingsView';
import { VouchersView } from './components/VouchersView';
import { buildDashboardSnapshot } from './engine/dashboardEngine';
import {
  applyAppUpdate,
  getAppUpdateState,
  registerAutoReloadBlocker,
  subscribeAppUpdateState,
  type AppUpdateState,
} from './pwa/registerSw';
import { AppStoreProvider, useAppStore } from './store/useAppStore';
import {
  DEFAULT_GOOGLE_AUTO_SYNC_DEBOUNCE_MS,
  canAutoPush,
  createGoogleAutoSyncController,
  getGoogleDriveRuntimeSnapshot,
  resetGoogleAutoSyncState,
  subscribeGoogleDriveRuntime,
  type GoogleAutoSyncController,
  type GoogleDriveRuntimeSnapshot,
} from './sync/googleDriveSync';
import { CURRENT_SCHEMA_VERSION } from './types/models';

const THEME_STORAGE_KEY = 'cardperk:theme';

function loadInitialDarkMode(): boolean {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  } catch {
    return false;
  }
}

function CardPerkWorkspace() {
  const {
    data,
    todayIso,
    loadStatus,
    isReadOnly,
    storageError,
    detectedSchemaVersion,
    lastPresetSyncResult,
    dismissPresetSyncBanner,
    acknowledgeRecovery,
  } = useAppStore();
  const [activeTab, setActiveTab] = useState<NavTab>('radar');
  const [isDark, setIsDark] = useState<boolean>(loadInitialDarkMode);
  const [icsModalOpen, setIcsModalOpen] = useState(false);
  const [updateState, setUpdateState] = useState<AppUpdateState>(getAppUpdateState);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [gdriveRuntime, setGdriveRuntime] = useState<GoogleDriveRuntimeSnapshot>(
    getGoogleDriveRuntimeSnapshot,
  );

  const latestDataRef = useRef(data);
  latestDataRef.current = data;
  const loadStatusRef = useRef(loadStatus);
  loadStatusRef.current = loadStatus;
  const isReadOnlyRef = useRef(isReadOnly);
  isReadOnlyRef.current = isReadOnly;
  const isInitialDataMountRef = useRef(true);
  const autoSyncControllerRef = useRef<GoogleAutoSyncController | null>(null);

  useEffect(() => {
    return subscribeAppUpdateState(setUpdateState);
  }, []);

  useEffect(() => {
    return subscribeGoogleDriveRuntime((snapshot) => {
      setGdriveRuntime(snapshot);
    });
  }, []);

  useEffect(() => {
    const controller = createGoogleAutoSyncController({
      debounceMs: DEFAULT_GOOGLE_AUTO_SYNC_DEBOUNCE_MS,
      getLatestData: () => latestDataRef.current,
      getLoadStatus: () => loadStatusRef.current,
      isReadOnly: () => isReadOnlyRef.current,
    });
    autoSyncControllerRef.current = controller;
    const unregisterReloadBlocker = registerAutoReloadBlocker(() => controller.hasPending());
    return () => {
      unregisterReloadBlocker();
      controller.dispose();
      autoSyncControllerRef.current = null;
    };
  }, []);

  // Optional debounced auto-upload to Google Drive AppData when enabled and holding a valid in-memory token.
  useEffect(() => {
    if (!canAutoPush({ loadStatus, isReadOnly })) {
      autoSyncControllerRef.current?.cancel();
      if (loadStatus === 'recovered') {
        // Surface explicit paused-recovered guidance when autoSync is enabled without ever pushing.
        autoSyncControllerRef.current?.scheduleIfDirty();
      }
      isInitialDataMountRef.current = false;
      return;
    }
    if (isInitialDataMountRef.current) {
      isInitialDataMountRef.current = false;
      return;
    }
    autoSyncControllerRef.current?.scheduleIfDirty();
  }, [
    data,
    loadStatus,
    isReadOnly,
    gdriveRuntime.connected,
    gdriveRuntime.configVersion,
    gdriveRuntime.autoSyncState.status,
  ]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.colorScheme = isDark ? 'dark' : 'light';
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#0f172a' : '#ffffff');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage write errors in restricted browsing contexts.
    }
  }, [isDark]);

  const urgentBadgeCount = useMemo(
    () => buildDashboardSnapshot(data, todayIso).kpi.urgentItemCount,
    [data, todayIso],
  );

  const handleTabChange = (nextTab: NavTab) => {
    if (nextTab === activeTab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setActiveTab(nextTab);
    window.scrollTo(0, 0);
  };

  const handleApplyUpdate = () => {
    setApplyingUpdate(true);
    void applyAppUpdate();
  };

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onTabChange={handleTabChange}
        urgentBadgeCount={urgentBadgeCount}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        headerRight={
          <button
            type="button"
            onClick={() => setIcsModalOpen(true)}
            aria-label="导出日历提醒 (.ics)"
            title="导出日历提醒 (.ics)"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-all hover:bg-slate-100 hover:text-slate-900 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            <CalendarPlus className="h-4 w-4" aria-hidden="true" />
          </button>
        }
      >
      {loadStatus === 'future-version' && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-950 shadow-2xs dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold">
                已进入只读保护模式（本地数据版本高于当前应用）
              </p>
              <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90">
                检测到本地数据为更新的 schema v{detectedSchemaVersion ?? '?'}（当前应用仅支持至 v
                {CURRENT_SCHEMA_VERSION}）。为避免旧版缓存覆盖新数据，已禁止所有写入与云同步，请刷新页面或更新应用后再编辑。
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={applyingUpdate}
            onClick={() => {
              if (updateState.status === 'ready') {
                handleApplyUpdate();
              } else {
                window.location.reload();
              }
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-amber-800 disabled:opacity-60 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${applyingUpdate ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {updateState.status === 'ready'
              ? applyingUpdate
                ? '正在更新...'
                : '立即更新应用'
              : '刷新页面'}
          </button>
        </div>
      )}

      {loadStatus === 'recovered' && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-950 shadow-2xs dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold">
                检测到本地数据异常并已降级恢复，已暂停自动云端上传
              </p>
              <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90">
                {storageError ? `${storageError} ` : ''}
                为防止残缺或异常的本地数据自动覆盖云端完整备份，请优先前往「设置」从云端拉取备份，或确认当前本地数据无误后再恢复自动同步。
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {activeTab !== 'settings' && (
              <button
                type="button"
                onClick={() => handleTabChange('settings')}
                className="inline-flex items-center rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-amber-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
              >
                前往设置拉取备份
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                acknowledgeRecovery();
                resetGoogleAutoSyncState();
              }}
              className="inline-flex items-center rounded-xl border border-amber-400/80 bg-white/80 px-3 py-1.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100 dark:hover:bg-amber-900/60"
            >
              确认本地数据正常
            </button>
          </div>
        </div>
      )}

      {updateState.status === 'ready' && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/90 px-4 py-3 text-xs text-sky-900 shadow-2xs dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-100"
        >
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>
              <strong>发现新版本</strong>（增量更新已静默预下载，点击即可秒切新版）
            </span>
          </div>
          <button
            type="button"
            disabled={applyingUpdate}
            onClick={handleApplyUpdate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${applyingUpdate ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {applyingUpdate ? '正在更新...' : '立即更新'}
          </button>
        </div>
      )}

      {lastPresetSyncResult && lastPresetSyncResult.changed && (
        <div
          role="status"
          className="mb-4 flex items-start justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-900 shadow-2xs dark:border-emerald-900/70 dark:bg-emerald-950/45 dark:text-emerald-100"
        >
          <div className="flex items-start gap-2">
            <Sparkles
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold">
                已自动同步最新模板卡福利（新增 {lastPresetSyncResult.totalAdded} 项 · 更新{' '}
                {lastPresetSyncResult.totalUpdated} 项 · 移除 {lastPresetSyncResult.totalRemoved} 项）
              </p>
              <p className="text-[11px] text-emerald-800/90 dark:text-emerald-200/90">
                涉及卡片：
                {lastPresetSyncResult.cardDetails
                  .map((item) => item.cardName)
                  .join('、')}
                （已有核销记录与自定义福利均已保留）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismissPresetSyncBanner}
            aria-label="关闭同步提示"
            className="rounded-lg p-1 text-emerald-700/80 transition-colors hover:bg-emerald-200/60 hover:text-emerald-950 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {activeTab === 'radar' ? (
        <DashboardView />
      ) : activeTab === 'cards' ? (
        <CardsView />
      ) : activeTab === 'vouchers' ? (
        <VouchersView />
      ) : (
        <SettingsView />
      )}
    </AppShell>

    <IcsExportModal open={icsModalOpen} onClose={() => setIcsModalOpen(false)} />
    </>
  );
}

export default function App() {
  return (
    <AppStoreProvider>
      <CardPerkWorkspace />
    </AppStoreProvider>
  );
}
