import { useEffect, useMemo, useState } from 'react';
import { AppShell, type NavTab } from './components/AppShell';
import { CardsView } from './components/CardsView';
import { DashboardView } from './components/DashboardView';
import { SettingsView } from './components/SettingsView';
import { VouchersView } from './components/VouchersView';
import { buildDashboardSnapshot } from './engine/dashboardEngine';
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

  return (
    <AppShell
      activeTab={activeTab}
      onTabChange={setActiveTab}
      urgentBadgeCount={urgentBadgeCount}
      isDark={isDark}
      onToggleTheme={() => setIsDark((prev) => !prev)}
    >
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
