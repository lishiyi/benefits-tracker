import { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppShell, type NavTab } from './components/AppShell';
import { CardsView } from './components/CardsView';
import { DashboardView } from './components/DashboardView';
import { SettingsView } from './components/SettingsView';
import { VouchersView } from './components/VouchersView';
import { buildDashboardSnapshot } from './engine/dashboardEngine';
import {
  applyAppUpdate,
  getAppUpdateState,
  subscribeAppUpdateState,
  type AppUpdateState,
} from './pwa/registerSw';
import { AppStoreProvider, useAppStore } from './store/useAppStore';

const THEME_STORAGE_KEY = 'cardperk:theme';

function loadInitialDarkMode(): boolean {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
  } catch {
    return false;
  }
}

function CardPerkWorkspace() {
  const { data } = useAppStore();
  const [activeTab, setActiveTab] = useState<NavTab>('radar');
  const [isDark, setIsDark] = useState<boolean>(loadInitialDarkMode);
  const [updateState, setUpdateState] = useState<AppUpdateState>(getAppUpdateState);
  const [applyingUpdate, setApplyingUpdate] = useState(false);

  useEffect(() => {
    return subscribeAppUpdateState(setUpdateState);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage write errors in restricted browsing contexts.
    }
  }, [isDark]);

  const urgentBadgeCount = useMemo(
    () => buildDashboardSnapshot(data, new Date()).kpi.urgentItemCount,
    [data],
  );

  const handleApplyUpdate = () => {
    setApplyingUpdate(true);
    void applyAppUpdate();
  };

  return (
    <AppShell
      activeTab={activeTab}
      onTabChange={setActiveTab}
      urgentBadgeCount={urgentBadgeCount}
      isDark={isDark}
      onToggleTheme={() => setIsDark((prev) => !prev)}
    >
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
  );
}

export default function App() {
  return (
    <AppStoreProvider>
      <CardPerkWorkspace />
    </AppStoreProvider>
  );
}
