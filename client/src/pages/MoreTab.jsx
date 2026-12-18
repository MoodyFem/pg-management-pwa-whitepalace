import React, { useEffect, useState } from 'react';
import {
  Building2,
  ClipboardList,
  HardDrive,
  KeyRound,
  RefreshCw,
  Tag
} from 'lucide-react';
import { PromosPanel } from '../components/PromosPanel.jsx';
import { SettingsBackupPanel } from '../components/SettingsBackupPanel.jsx';
import { PropertyAdminPanel } from '../components/PropertyAdminPanel.jsx';
import { syncEngine } from '../sync/syncEngine.js';
import { dbClient } from '../db/dbClient.js';
import { formatDateDisplay, formatINR } from '../domain/formatters.js';

/**
 * More hub routing to Settings & SQLite Backups, 6-Month Vacated/Evicted Exit Log,
 * Sync Diagnostics, and Admin-only Promos & Multi-Building / Schema DDL tools.
 * @param {object} props
 */
export function MoreTab({ data, syncState, role, onOpenPinModal }) {
  const isAdmin = role === 'ADMIN';
  const [section, setSection] = useState('SETTINGS');
  const [vacateLogs, setVacateLogs] = useState([]);
  const [exitFilter, setExitFilter] = useState('ALL');

  const activeSection =
    !isAdmin && (section === 'PROMOS' || section === 'PROPERTY') ? 'SETTINGS' : section;

  useEffect(() => {
    if (activeSection !== 'EXIT_LOG') return;
    dbClient
      .query(
        'SELECT * FROM vacate_logs WHERE deleted_at IS NULL ORDER BY vacated_date DESC, created_at DESC'
      )
      .then((rows) => setVacateLogs(rows || []))
      .catch(() => setVacateLogs([]));
  }, [activeSection, data.stays]);

  const menuTabs = [
    { id: 'SETTINGS', label: 'Settings', icon: HardDrive },
    { id: 'EXIT_LOG', label: 'Exit Log', icon: ClipboardList },
    ...(isAdmin ? [{ id: 'PROMOS', label: 'Promos', icon: Tag }] : []),
    ...(isAdmin ? [{ id: 'PROPERTY', label: 'Property', icon: Building2 }] : []),
    { id: 'SYNC', label: 'Sync', icon: RefreshCw }
  ];

  const filteredLogs = vacateLogs.filter((log) =>
    exitFilter === 'ALL' ? true : String(log.exit_type || '').toUpperCase() === exitFilter
  );

  return (
    <div className="space-y-4">
      <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {menuTabs.map((t) => {
          const Icon = t.icon;
          const active = activeSection === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`tap-target flex shrink-0 flex-1 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-bold transition ${
                active ? 'bg-teal-700 text-white' : 'text-slate-600'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {activeSection === 'SETTINGS' && (
        <SettingsBackupPanel data={data} syncState={syncState} role={role} />
      )}

      {activeSection === 'EXIT_LOG' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Vacated / Evicted Log (6 Months)
              </h2>
              <p className="text-xs text-slate-500">
                Auto-purged after 180 days • KYC photos scrubbed on exit
              </p>
            </div>
          </div>

          <div className="flex gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
            {['ALL', 'VACATED', 'EVICTED'].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setExitFilter(f)}
                className={`tap-target flex-1 rounded-lg text-xs font-bold ${
                  exitFilter === f ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                {f === 'ALL' ? `All (${vacateLogs.length})` : f}
              </button>
            ))}
          </div>

          {filteredLogs.length === 0 ? (
            <div className="pg-card border-dashed text-center text-xs text-slate-500">
              No vacated or evicted records in the last 6 months.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredLogs.map((log) => {
                const isEvicted = String(log.exit_type || '').toUpperCase() === 'EVICTED';
                return (
                  <div key={log.id} className="pg-card space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-slate-900">
                            {log.tenant_name}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isEvicted
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-teal-100 text-teal-800'
                            }`}
                          >
                            {log.exit_type}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          {log.unit_name} • {log.bed_label} • {log.phone}
                        </p>
                      </div>
                      <div className="text-right text-[11px]">
                        <p className="font-semibold text-slate-800">
                          Out {formatDateDisplay(log.vacated_date)}
                        </p>
                        {Number(log.deposit_refunded) > 0 && (
                          <p className="text-emerald-700">
                            Refunded {formatINR(log.deposit_refunded)}
                          </p>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Stay: {formatDateDisplay(log.check_in_date)} →{' '}
                      {formatDateDisplay(log.vacated_date)}
                      {log.reason ? ` • Reason: ${log.reason}` : ''}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeSection === 'PROMOS' && isAdmin && <PromosPanel data={data} role={role} />}

      {activeSection === 'PROPERTY' && isAdmin && <PropertyAdminPanel data={data} role={role} />}

      {activeSection === 'SYNC' && (
        <div className="space-y-3 text-xs">
          <div className="pg-card space-y-2">
            <h3 className="text-sm font-bold text-slate-900">Device &amp; Sync Diagnostics</h3>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3">
              <div>
                <span className="text-[11px] text-slate-500">Status</span>
                <p className="font-bold text-slate-900">{syncState.status}</p>
              </div>
              <div>
                <span className="text-[11px] text-slate-500">Active Role</span>
                <p className="font-bold text-teal-800">{role}</p>
              </div>
              <div>
                <span className="text-[11px] text-slate-500">Pending Outbox</span>
                <p className="font-bold text-slate-900">{syncState.pendingCount} op(s)</p>
              </div>
              <div>
                <span className="text-[11px] text-slate-500">Last Synced Seq</span>
                <p className="font-mono font-bold text-slate-900">#{syncState.lastSyncedSeq}</p>
              </div>
            </div>
            <p className="font-mono text-[11px] text-slate-500">
              Device ID: {syncState.deviceId}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  syncEngine.connect();
                  syncEngine.pushOutbox();
                }}
                className="pg-btn-secondary"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Sync Now
              </button>
              <button type="button" onClick={onOpenPinModal} className="pg-btn-primary text-xs">
                <KeyRound className="h-3.5 w-3.5" /> Switch PIN
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}