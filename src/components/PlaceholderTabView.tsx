import { CreditCard, Database, Settings, Sparkles, Ticket, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { CURRENT_SCHEMA_VERSION } from '../types/models';
import type { NavTab } from './AppShell';

interface PlaceholderTabViewProps {
  tab: Exclude<NavTab, 'radar'>;
}

const TAB_META = {
  cards: {
    icon: CreditCard,
    title: '卡片管理',
    description: '即将支持添加信用卡、配置年费、开卡周年日与周期福利模板。',
  },
  vouchers: {
    icon: Ticket,
    title: '卡券钱包',
    description: '即将支持管理免费房券 (FNC)、航司代金券、礼品卡与到期提醒。',
  },
  settings: {
    icon: Settings,
    title: '设置与数据',
    description: '即将支持 JSON 备份导出/导入、主题偏好与本地数据管理。',
  },
} as const;

export function PlaceholderTabView({ tab }: PlaceholderTabViewProps) {
  const { data, isDemoDataLoaded, loadDemoData, clearAllData } = useAppStore();
  const meta = TAB_META[tab];
  const Icon = meta.icon;

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-white">{meta.title}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">功能建设中 · 下一阶段上线</p>
          </div>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {meta.description}
        </p>

        <div className="mt-5 grid grid-cols-3 gap-3 border-t border-slate-100 pt-5 dark:border-slate-800">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">已追踪卡片</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
              {data.cards.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">周期福利</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
              {data.benefits.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">卡券数量</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums dark:text-white">
              {data.vouchers.length}
            </p>
          </div>
        </div>
      </div>

      {tab === 'settings' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  演示数据快捷开关
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  本地存储 Schema v{CURRENT_SCHEMA_VERSION} · 所有数据仅保存在当前浏览器
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {data.cards.length === 0 ? (
                <button
                  type="button"
                  onClick={loadDemoData}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  加载演示数据
                </button>
              ) : (
                <button
                  type="button"
                  onClick={clearAllData}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {isDemoDataLoaded ? '清空演示数据' : '清空本地数据'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
