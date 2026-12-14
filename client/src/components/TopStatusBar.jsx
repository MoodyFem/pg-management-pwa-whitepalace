import React from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X
} from 'lucide-react';
import { syncEngine } from '../sync/syncEngine.js';

/**
 * Persistent top status bar displaying WebSocket sync status (Online/Syncing/Offline),
 * pending _sync_outbox count, active role badge (Admin vs Staff), and error alerts.
 * @param {object} props
 * @param {object} props.syncState
 * @param {string} [props.pgName]
 * @param {Function} props.onOpenPinModal
 */
export function TopStatusBar({ syncState, pgName, onOpenPinModal }) {
  const { status, role, pendingCount, activeUsers, lastError } = syncState;
  const isAdmin = role === 'ADMIN';

  const statusMeta =
    status === 'ONLINE'
      ? {
          icon: Cloud,
          label: 'Online',
          cls: 'bg-emerald-50 text-emerald-700 border-emerald-200'
        }
      : status === 'SYNCING'
      ? {
          icon: RefreshCw,
          label: 'Syncing',
          cls: 'bg-amber-50 text-amber-700 border-amber-200',
          spin: true
        }
      : {
          icon: CloudOff,
          label: 'Offline',
          cls: 'bg-slate-100 text-slate-600 border-slate-300'
        };

  const StatusIcon = statusMeta.icon;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur safe-pt">
      <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold tracking-tight text-slate-900">
            {pgName || 'PG Manager'}
          </h1>
          <p className="text-[11px] text-slate-500">
            {activeUsers.length > 0
              ? `${activeUsers.length}/5 devices connected`
              : 'Local SQLite ready'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <div
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${statusMeta.cls}`}
            title="WebSocket Sync Status"
          >
            <StatusIcon className={`h-3.5 w-3.5 ${statusMeta.spin ? 'animate-spin' : ''}`} />
            <span>{statusMeta.label}</span>
            {pendingCount > 0 && (
              <span className="ml-0.5 rounded-full bg-amber-600 px-1.5 text-[10px] font-bold text-white">
                {pendingCount}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenPinModal}
            className={`tap-target inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition active:scale-95 ${
              isAdmin
                ? 'border-teal-300 bg-teal-50 text-teal-800'
                : 'border-indigo-200 bg-indigo-50 text-indigo-700'
            }`}
          >
            {isAdmin ? <ShieldCheck className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
            <span>{isAdmin ? 'Admin' : 'Staff'}</span>
          </button>
        </div>
      </div>

      {lastError && (
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2 border-t border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800">
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
            <span>{lastError}</span>
          </div>
          <button
            type="button"
            onClick={() => syncEngine.clearError()}
            className="rounded p-1 text-rose-600 hover:bg-rose-100"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </header>
  );
}