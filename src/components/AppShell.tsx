import type { ReactNode } from 'react';
import { CreditCard, Moon, Radar, Settings, Sun, Ticket } from 'lucide-react';

export type NavTab = 'radar' | 'cards' | 'vouchers' | 'settings';

interface NavItemConfig {
  id: NavTab;
  label: string;
  icon: typeof Radar;
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  { id: 'radar', label: '雷达', icon: Radar },
  { id: 'cards', label: '卡片', icon: CreditCard },
  { id: 'vouchers', label: '卡券', icon: Ticket },
  { id: 'settings', label: '设置', icon: Settings },
] as const;

interface AppShellProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  urgentBadgeCount: number;
  isDark: boolean;
  onToggleTheme: () => void;
  headerRight?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  activeTab,
  onTabChange,
  urgentBadgeCount,
  isDark,
  onToggleTheme,
  headerRight,
  children,
}: AppShellProps) {
  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Header (Sticky with iOS safe-area-inset-top & landscape safe-area support; includes nav tabs on md+) */}
      <header
        className="touch-chrome sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        <div className="mx-auto flex h-12 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6 md:h-14">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
              <Radar className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="leading-tight">
              <span className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
                CardPerk
              </span>
            </div>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav aria-label="主导航" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.id === 'radar' && urgentBadgeCount > 0 && (
                    <span
                      className={`ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${
                        isActive
                          ? 'bg-rose-500 text-white'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                      }`}
                    >
                      {urgentBadgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {headerRight}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
              title={isDark ? '切换到浅色模式' : '切换到深色模式'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-all hover:bg-slate-100 hover:text-slate-900 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-4xl pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(6rem+env(safe-area-inset-bottom))] pt-3 sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] md:pb-12 md:pt-6">
        {children}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="底部导航"
        className="touch-chrome fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 md:hidden"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        <div className="mx-auto grid max-w-4xl grid-cols-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-xs font-medium transition-all active:scale-95 active:opacity-75 ${
                  isActive
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <span className="relative">
                  <Icon
                    className={`h-5 w-5 ${isActive ? 'stroke-[2.25]' : 'stroke-[1.75]'}`}
                    aria-hidden="true"
                  />
                  {item.id === 'radar' && urgentBadgeCount > 0 && (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold leading-4 text-white tabular-nums">
                      {urgentBadgeCount}
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-0.5 w-8 rounded-full bg-slate-900 dark:bg-white"
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
