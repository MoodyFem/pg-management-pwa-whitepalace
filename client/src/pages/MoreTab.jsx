import React, { useState } from 'react';
import {
  Building2,
  HardDrive,
  KeyRound,
  RefreshCw,
  Tag
} from 'lucide-react';
import { PromosPanel } from '../components/PromosPanel.jsx';
import { SettingsBackupPanel } from '../components/SettingsBackupPanel.jsx';
import { PropertyAdminPanel } from '../components/PropertyAdminPanel.jsx';
import { syncEngine } from '../sync/syncEngine.js';

/**
 * More hub routing to Settings & SQLite Backups, Sync Diagnostics,
 * and Admin-only Promos & Multi-Building / Schema DDL tools.
 * @param {object} props
 * @param {object} props.data
 * @param {object} props.syncState
 * @param {'ADMIN'|'STAFF'} props.role
 * @param {Function} props.onOpenPinModal
 */
export function MoreTab({ data, syncState, role, onOpenPinModal }) {
  const isAdmin = role === 'ADMIN';
  const [section, setSection] = useState('SETTINGS');

  // Ensure Staff cannot remain on an Admin-only sub-section after switching PIN
  const activeSection =
    !isAdmin && (section === 'PROMOS' || section === 'PROPERTY') ? 'SETTINGS' : section;

  const menuTabs = [
    { id: 'SETTINGS', label: 'Settings', icon: HardDrive },
    ...(isAdmin ? [{ id: 'PROMOS', label: 'Promos', icon: Tag }] : []),
    ...(isAdmin ? [{ id: 'PROPERTY', label: 'Property', icon: Building2 }] : []),
    { id: 'SYNC', label: 'Sync', icon: RefreshCw }
  ];

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {menuTabs.map((t) => {
          const Icon = t.icon;
          const active = activeSection === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`tap-target flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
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