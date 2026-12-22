'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/format';

export function KiboCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-white/[0.08] bg-[#121721]/95 shadow-lg shadow-black/20 backdrop-blur-sm',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function KiboBadge({
  children,
  variant = 'neutral',
  className,
}: {
  children: ReactNode;
  variant?: 'neutral' | 'emerald' | 'crimson' | 'amber' | 'cyan';
  className?: string;
}) {
  const variants: Record<string, string> = {
    neutral: 'border-white/10 bg-white/[0.05] text-slate-200',
    emerald: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
    crimson: 'border-[#FF4655]/35 bg-[#FF4655]/15 text-[#FF7B86]',
    amber: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
    cyan: 'border-cyan-500/30 bg-cyan-500/15 text-cyan-300',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium tracking-wide',
        variants[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function KiboKpiTile({
  label,
  value,
  sublabel,
  deltaText,
  deltaPositive,
  accent,
}: {
  label: string;
  value: string;
  sublabel?: string;
  deltaText?: string | null;
  deltaPositive?: boolean | null;
  accent?: 'emerald' | 'crimson' | 'amber' | 'default';
}) {
  const accentColor =
    accent === 'emerald'
      ? 'text-emerald-400'
      : accent === 'crimson'
        ? 'text-[#FF4655]'
        : accent === 'amber'
          ? 'text-amber-400'
          : 'text-white';

  return (
    <div className="rounded-lg border border-white/[0.07] bg-[#161C28]/90 p-3.5 transition-colors hover:border-white/[0.14]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {label}
        </span>
        {deltaText && (
          <span
            className={cn(
              'tabular-nums text-[11px] font-medium',
              deltaPositive === true
                ? 'text-emerald-400'
                : deltaPositive === false
                  ? 'text-[#FF4655]'
                  : 'text-slate-400',
            )}
          >
            {deltaText}
          </span>
        )}
      </div>
      <div className={cn('mt-1.5 font-mono text-2xl font-bold tracking-tight tabular-nums', accentColor)}>
        {value}
      </div>
      {sublabel && <div className="mt-0.5 text-xs text-slate-400 tabular-nums">{sublabel}</div>}
    </div>
  );
}

export function KiboTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  activeTab: T;
  onChange: (id: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0F141D] p-1"
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              'flex min-h-11 items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-all cursor-pointer',
              active
                ? 'bg-[#FF4655] text-white shadow-sm shadow-[#FF4655]/30'
                : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
            )}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums',
                  active ? 'bg-black/20 text-white' : 'bg-white/[0.06] text-slate-400',
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function KiboSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn('animate-pulse rounded-lg bg-white/[0.06]', className)}
      aria-hidden="true"
    />
  );
}
