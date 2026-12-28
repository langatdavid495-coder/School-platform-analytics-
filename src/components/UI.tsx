import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X, Printer } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
}

interface UIContextValue {
  toast: (message: string, kind?: ToastKind) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  openPrint: (title: string, content: React.ReactNode, landscape?: boolean) => void;
  closePrint: () => void;
}

const UIContext = createContext<UIContextValue | null>(null);

export function useUI(): UIContextValue {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used inside UIProvider');
  return ctx;
}

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    opts: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [printState, setPrintState] = useState<{
    title: string;
    content: React.ReactNode;
    landscape?: boolean;
  } | null>(null);

  const toast = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ opts, resolve });
    });
  }, []);

  const openPrint = useCallback((title: string, content: React.ReactNode, landscape = false) => {
    setPrintState({ title, content, landscape });
  }, []);

  const closePrint = useCallback(() => {
    setPrintState(null);
  }, []);

  return (
    <UIContext.Provider value={{ toast, confirm, openPrint, closePrint }}>
      {children}

      {/* Non-blocking Toast Stack */}
      <div
        className="no-print fixed right-4 bottom-4 z-[90] flex flex-col gap-2 max-w-[min(380px,calc(100vw-2rem))]"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm shadow-sm ${
              t.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : t.kind === 'error'
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : 'border-slate-200 bg-white text-slate-900'
            }`}
          >
            {t.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            ) : t.kind === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F627A]" />
            )}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-slate-500 hover:text-slate-800"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {/* In-app Confirmation Dialog */}
      {confirmState && (
        <div
          className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-[#0F1F33]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-base font-semibold text-[#0F1F33]">{confirmState.opts.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {confirmState.opts.description}
            </p>
            <div className="mt-6 flex items-center justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  confirmState.resolve(false);
                  setConfirmState(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant={confirmState.opts.danger ? 'danger' : 'primary'}
                onClick={() => {
                  confirmState.resolve(true);
                  setConfirmState(null);
                }}
              >
                {confirmState.opts.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* In-app Print Preview Overlay (zero pop-up blocker issues) */}
      {printState && (
        <div className="print-shell fixed inset-0 z-[95] flex flex-col bg-[#F5F7FA]">
          <div className="no-print flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#0F1F33]">{printState.title}</p>
              <p className="text-xs text-slate-500">Print preview · Use Save as PDF in your print dialog</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="primary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print / Save PDF
              </Button>
              <Button variant="secondary" onClick={closePrint}>
                Close
              </Button>
            </div>
          </div>
          <div className="print-shell flex-1 overflow-y-auto p-4 sm:p-8">
            {printState.landscape && (
              <style>{`@media print { @page { size: A4 landscape; margin: 7mm; } }`}</style>
            )}
            <div className={`mx-auto ${printState.landscape ? 'max-w-[1360px]' : 'max-w-[1000px]'}`}>
              {printState.content}
            </div>
          </div>
        </div>
      )}
    </UIContext.Provider>
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'success' | 'ghost';
  size?: 'sm' | 'md';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
  const sizes = {
    sm: 'px-3 py-1.5 text-xs min-h-[34px]',
    md: 'px-4 py-2 text-sm min-h-[42px]',
  };
  const variants = {
    primary: 'bg-[#0F627A] text-white hover:bg-[#0B4D61]',
    secondary: 'bg-white text-[#0F1F33] border border-slate-300 hover:bg-slate-50',
    success: 'bg-emerald-700 text-white hover:bg-emerald-800',
    danger: 'bg-red-700 text-white hover:bg-red-800',
    ghost: 'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  };
  return (
    <button type={type} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props} />
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold text-slate-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#0F1F33] placeholder:text-slate-400 focus:border-[#0F627A] min-h-[44px]';

export const selectCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#0F1F33] focus:border-[#0F627A] min-h-[44px]';

export const textareaCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#0F1F33] placeholder:text-slate-400 focus:border-[#0F627A]';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-[#0F1F33] sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-5 sm:p-6 ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {title && <h2 className="text-base font-semibold text-[#0F1F33]">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  meta,
}: {
  label: string;
  value: string | number;
  meta?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1.5 text-2xl font-bold tracking-tight text-[#0F1F33] tabular-nums">{value}</p>
      {meta && <p className="mt-1 text-xs text-slate-500">{meta}</p>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center">
      <p className="text-sm font-semibold text-[#0F1F33]">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-xs text-slate-600">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function DataTable({
  headers,
  rows,
  emptyText = 'No records available.',
  numericCols = [],
}: {
  headers: string[];
  rows: Array<Array<React.ReactNode>>;
  emptyText?: string;
  numericCols?: number[];
}) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[540px] border-collapse bg-white text-left text-sm">
        <thead className="bg-slate-50">
          <tr>
            {headers.map((h, i) => (
              <th
                key={h + i}
                className={`border-b border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-slate-700 whitespace-nowrap ${
                  numericCols.includes(i) ? 'text-right' : ''
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="px-3.5 py-6 text-center text-xs text-slate-500">
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row, ri) => (
              <tr key={ri} className="hover:bg-slate-50/80">
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`px-3.5 py-2.5 text-sm text-slate-800 align-middle ${
                      numericCols.includes(ci) ? 'text-right tabular-nums font-mono text-xs' : ''
                    }`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
