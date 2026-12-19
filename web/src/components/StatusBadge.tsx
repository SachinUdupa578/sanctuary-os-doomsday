import React from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Info,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Zap,
} from 'lucide-react';
import type {
  AssignmentStatus,
  ModelStatus,
  ShelterDerivedStatus,
  SosPriority,
  SosStatus,
  ZoneStatus,
} from '../types/api';

export const ZoneStatusBadge: React.FC<{ status: ZoneStatus; compact?: boolean }> = ({ status, compact }) => {
  const cfg = {
    safe: {
      label: 'SAFE',
      cls: 'bg-safe/15 text-safe border-safe/40',
      Icon: CheckCircle2,
    },
    warning: {
      label: 'WARNING',
      cls: 'bg-warning/15 text-warning border-warning/40',
      Icon: AlertTriangle,
    },
    dangerous: {
      label: 'DANGEROUS',
      cls: 'bg-danger/15 text-danger border-danger/40',
      Icon: AlertOctagon,
    },
  }[status];

  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider ${cfg.cls}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {!compact ? cfg.label : cfg.label}
    </span>
  );
};

export const PriorityBadge: React.FC<{ priority: SosPriority }> = ({ priority }) => {
  const cfg = {
    immediate: {
      label: 'IMMEDIATE',
      cls: 'bg-danger/20 text-danger border-danger/50',
      Icon: AlertOctagon,
    },
    urgent: {
      label: 'URGENT',
      cls: 'bg-warning/20 text-warning border-warning/50',
      Icon: AlertTriangle,
    },
    routine: {
      label: 'ROUTINE',
      cls: 'bg-info/15 text-info border-info/40',
      Icon: Info,
    },
  }[priority];

  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider ${cfg.cls}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {cfg.label}
    </span>
  );
};

export const ShelterStatusBadge: React.FC<{ status: ShelterDerivedStatus }> = ({ status }) => {
  const cfg = {
    open: {
      label: 'OPEN',
      cls: 'bg-safe/15 text-safe border-safe/40',
      Icon: ShieldCheck,
    },
    full: {
      label: 'FULL',
      cls: 'bg-warning/15 text-warning border-warning/40',
      Icon: ShieldAlert,
    },
    compromised: {
      label: 'COMPROMISED',
      cls: 'bg-danger/20 text-danger border-danger/50',
      Icon: ShieldOff,
    },
  }[status];

  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider ${cfg.cls}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {cfg.label}
    </span>
  );
};

export const AssignmentStatusBadge: React.FC<{ status: AssignmentStatus | SosStatus }> = ({ status }) => {
  const map: Record<string, string> = {
    assigned: 'bg-info/15 text-info border-info/40',
    en_route: 'bg-lime/15 text-lime border-lime/40',
    arrived: 'bg-safe/15 text-safe border-safe/40',
    resolved: 'bg-safe/15 text-safe border-safe/40',
    no_route: 'bg-danger/20 text-danger border-danger/50',
    unroutable: 'bg-danger/20 text-danger border-danger/50',
    open: 'bg-warning/15 text-warning border-warning/40',
    cancelled: 'bg-disabled/20 text-text-muted border-disabled/40',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${
        map[status] || 'bg-panel-raised text-text-muted border-border'
      }`}
    >
      {status.replace('_', ' ')}
    </span>
  );
};

export const ModelStatusBadge: React.FC<{ name: string; status: ModelStatus }> = ({ name, status }) => {
  const isActive = status === 'active';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${
        isActive
          ? 'bg-safe/10 text-safe border-safe/30'
          : 'bg-warning/15 text-warning border-warning/50'
      }`}
    >
      <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{name}:</span>
      <span className="font-bold uppercase">{status}</span>
    </span>
  );
};
