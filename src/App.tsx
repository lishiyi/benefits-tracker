import { CreditCard, ShieldCheck } from 'lucide-react';
import { CURRENT_SCHEMA_VERSION } from './types/models';

export default function App() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-8 shadow-xl">
        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <CreditCard className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">CardPerk</h1>
            <p className="text-xs text-slate-400">Credit Card Benefits &amp; Voucher Tracker</p>
          </div>
        </div>

        <p className="text-sm leading-relaxed text-slate-300">
          Foundation scaffold initialized. Core data models, cycle calculation engine, and local
          storage layer are ready.
        </p>

        <div className="mt-6 flex items-center justify-between border-t border-slate-800 pt-4 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Local-first storage
          </span>
          <span className="font-mono">schema v{CURRENT_SCHEMA_VERSION}</span>
        </div>
      </section>
    </main>
  );
}
