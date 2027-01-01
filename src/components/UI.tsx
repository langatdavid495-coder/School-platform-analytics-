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
            className={`animate-soft-in flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm shadow-[0_8px_24px_rgba(11,29,46,0.12)] ${
              t.kind === 'success'
                ? 'border-emerald-200 bg-white text-emerald-950'
                : t.kind === 'error'
                  ? 'border-red-200 bg-white text-red-950'
                  : 'border-[#E4E7EC] bg-white text-[#111827]'
            }`}
          >
            {t.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : t.kind === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1E3A8A]" />
            )}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="rounded-md p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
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
          className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-[#0F172A]/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-soft-in w-full max-w-md rounded-2xl border border-[#E4E7EC] bg-white p-6 shadow-[0_24px_60px_rgba(15,23,42,0.2)]">
            <h3 className="font-display text-lg font-semibold text-[#111827]">
              {confirmState.opts.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {confirmState.opts.description}
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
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
        <div className="print-shell fixed inset-0 z-[95] flex flex-col bg-[#F1F3F6]">
          <div className="no-print flex items-center justify-between gap-4 border-b border-[#E4E7EC] bg-white/95 px-4 py-3 backdrop-blur-md sm:px-6">
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold text-[#111827]">
                {printState.title}
              </p>
              <p className="text-xs text-slate-500">
                Print preview · Choose Save as PDF in your print dialog
              </p>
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
    'inline-flex items-center justify-center gap-2 rounded-xl font-medium whitespace-nowrap shrink-0 select-none touch-manipulation transition-[transform,background-color,border-color,color,box-shadow,filter] duration-75 ease-out cursor-pointer active:scale-[0.96] active:brightness-[0.96] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 disabled:active:brightness-100';
  const sizes = {
    sm: 'px-3.5 py-1.5 text-xs min-h-[34px]',
    md: 'px-4 py-2 text-sm min-h-[42px]',
  };
  const variants = {
    primary:
      'bg-[#1E3A8A] text-white shadow-[0_1px_2px_rgba(30,58,138,0.24)] hover:bg-[#172D6B] hover:shadow-[0_4px_12px_rgba(30,58,138,0.22)]',
    secondary:
      'bg-white text-[#111827] border border-[#E4E7EC] hover:border-[#CBD5E1] hover:bg-[#F7F8FA]',
    success:
      'bg-emerald-700 text-white shadow-[0_1px_2px_rgba(4,120,87,0.24)] hover:bg-emerald-800 hover:shadow-[0_4px_12px_rgba(4,120,87,0.2)]',
    danger:
      'bg-red-700 text-white shadow-[0_1px_2px_rgba(185,28,28,0.24)] hover:bg-red-800',
    ghost: 'bg-transparent text-slate-600 hover:bg-[#F1F3F6] hover:text-[#111827]',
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
  'w-full rounded-xl border border-[#D9DEE7] bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none min-h-[44px]';

export const selectCls =
  'w-full rounded-xl border border-[#D9DEE7] bg-white px-3.5 py-2.5 text-sm text-[#111827] transition-colors hover:border-slate-400 focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none min-h-[44px]';

export const textareaCls =
  'w-full rounded-xl border border-[#D9DEE7] bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 transition-colors hover:border-slate-400 focus:border-[#1E3A8A] focus:ring-2 focus:ring-[#1E3A8A]/15 focus:outline-none';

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
    <div className="mb-6 flex flex-col gap-3 border-b border-[#E4E7EC] pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#111827] text-balance sm:text-[28px]">
          {title}
        </h1>
        {description && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#4B5563]">{description}</p>}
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
    <section
      className={`rounded-2xl border border-[#E4E7EC] bg-white p-5 sm:p-6 ${className}`}
    >
      {(title || actions) && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {title && (
              <h2 className="font-display text-[17px] font-semibold tracking-tight text-[#111827]">
                {title}
              </h2>
            )}
            {subtitle && <p className="mt-0.5 text-xs text-[#6B7280]">{subtitle}</p>}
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
  icon: Icon,
}: {
  label: string;
  value: string | number;
  meta?: string;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="rounded-2xl border border-[#E4E7EC] bg-white p-4 transition-colors duration-75 hover:border-[#1E3A8A]/40">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-[#6B7280]">{label}</p>
        {Icon && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1E3A8A]">
            <Icon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#111827] tabular-nums">
        {value}
      </p>
      {meta && <p className="mt-1 text-xs text-[#6B7280]">{meta}</p>}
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
    <div className="rounded-2xl border border-dashed border-[#D1D5DB] bg-[#F7F8FA] px-6 py-12 text-center">
      <p className="font-display text-base font-semibold text-[#111827]">{title}</p>
      <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#4B5563]">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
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
    <div className="w-full overflow-x-auto rounded-xl border border-[#E4E7EC]">
      <table className="w-full min-w-[540px] border-collapse bg-white text-left text-sm">
        <thead className="bg-[#F7F8FA]">
          <tr>
            {headers.map((h, i) => (
              <th
                key={h + i}
                className={`border-b border-[#E4E7EC] px-4 py-3 text-xs font-semibold text-[#4B5563] whitespace-nowrap ${
                  numericCols.includes(i) ? 'text-right' : ''
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F1F3F6]">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="px-4 py-8 text-center text-xs text-[#6B7280]">
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row, ri) => (
              <tr key={ri} className="transition-colors duration-75 hover:bg-[#F7F9FC]">
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`px-4 py-3 text-sm text-[#1F2937] align-middle ${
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
