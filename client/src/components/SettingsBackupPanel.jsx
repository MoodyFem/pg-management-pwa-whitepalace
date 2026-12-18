import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, HardDrive, ShieldCheck, Upload } from 'lucide-react';
import { dbClient } from '../db/dbClient.js';
import { deterministicUUID } from '../db/uuid.js';
import { todayISO } from '../domain/formatters.js';
import { saveSettingAdmin } from '../services/ledgerActions.js';

/**
 * Local SQLite Backup & Restore controls (all roles) and Admin-only PG Configuration
 * including Auto-WhatsApp receipt toggle, default pro-rata divisor, daily rate bounds, and PINs.
 * @param {object} props
 */
export function SettingsBackupPanel({ data, syncState, role }) {
  const isAdmin = role === 'ADMIN';
  const fileInputRef = useRef(null);
  const settingsMap = data.settingsMap || {};
  const rowsByKey = data.settingsRowsByKey || {};

  const [pgName, setPgName] = useState(settingsMap.pg_name || '');
  const [pgPhone, setPgPhone] = useState(settingsMap.pg_phone || '');
  const [divisorMode, setDivisorMode] = useState(settingsMap.prorata_divisor_mode || 'STANDARD_30');
  const [autoWhatsApp, setAutoWhatsApp] = useState(settingsMap.auto_whatsapp_receipt !== '0');
  const [dailyMin, setDailyMin] = useState(settingsMap.daily_rate_min || '300');
  const [dailyMax, setDailyMax] = useState(settingsMap.daily_rate_max || '500');
  const [dailyDefault, setDailyDefault] = useState(settingsMap.daily_rate_default || '400');
  const [defaultDep, setDefaultDep] = useState(settingsMap.default_security_deposit || '10000');
  const [adminPin, setAdminPin] = useState(settingsMap.admin_pin || '9999');
  const [staffPin, setStaffPin] = useState(settingsMap.staff_pin || '1234');

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleExportSqlite = async () => {
    setError('');
    setMessage('');
    try {
      const buffer = await dbClient.exportDatabaseBuffer();
      const blob = new Blob([buffer], { type: 'application/x-sqlite3' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pg-manager-backup-${todayISO()}.sqlite`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage('SQLite backup exported successfully.');
    } catch (err) {
      setError(err.message || 'Export failed.');
    }
  };

  const handleImportSqlite = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setMessage('');
    try {
      const buf = await file.arrayBuffer();
      await dbClient.importDatabaseBuffer(buf);
      setMessage('Backup restored into local SQLite & IndexedDB.');
    } catch (err) {
      setError(err.message || 'Invalid SQLite backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveAdminSettings = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const updates = [
        ['pg_name', pgName],
        ['pg_phone', pgPhone],
        ['prorata_divisor_mode', divisorMode],
        ['auto_whatsapp_receipt', autoWhatsApp ? '1' : '0'],
        ['daily_rate_min', dailyMin],
        ['daily_rate_max', dailyMax],
        ['daily_rate_default', dailyDefault],
        ['default_security_deposit', defaultDep],
        ['admin_pin', adminPin],
        ['staff_pin', staffPin]
      ];
      for (const [key, val] of updates) {
        const row = rowsByKey[key];
        if (row && String(row.setting_value) !== String(val)) {
          await saveSettingAdmin({ role, settingRow: row, newValue: val });
        } else if (!row && key === 'auto_whatsapp_receipt') {
          await dbClient.mutate(
            [
              {
                table: 'settings',
                action: 'INSERT',
                record: {
                  id: deterministicUUID(`seed:setting:${key}`),
                  setting_key: key,
                  setting_value: String(val),
                  description: 'Auto-open WhatsApp receipt when payment is marked Paid (1/0)'
                }
              }
            ],
            role
          );
        }
      }
      setMessage('PG Settings saved and queued for real-time sync.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="pg-card space-y-3">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">Local SQLite Backup &amp; Restore</h3>
        </div>
        <p className="text-xs text-slate-600">
          Automatic IndexedDB snapshots run 300ms after every write.
          {syncState.lastBackupAt && (
            <span className="mt-0.5 block text-[11px] text-emerald-700">
              Last auto-backup: {new Date(syncState.lastBackupAt).toLocaleTimeString()}
            </span>
          )}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={handleExportSqlite} className="pg-btn-secondary">
            <Download className="h-4 w-4 text-teal-700" /> Export .sqlite
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="pg-btn-secondary"
          >
            <Upload className="h-4 w-4 text-indigo-700" /> Restore Backup
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".sqlite,.db,application/x-sqlite3"
            onChange={handleImportSqlite}
            className="hidden"
          />
        </div>
      </section>

      {isAdmin && (
        <form onSubmit={handleSaveAdminSettings} className="pg-card space-y-3 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-teal-800">
            <ShieldCheck className="h-4 w-4" />
            <span>Admin: PG Billing &amp; Tariff Settings</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="pg-label">PG Name</label>
              <input
                type="text"
                value={pgName}
                onChange={(e) => setPgName(e.target.value)}
                className="pg-input"
              />
            </div>
            <div>
              <label className="pg-label">Manager Phone</label>
              <input
                type="text"
                value={pgPhone}
                onChange={(e) => setPgPhone(e.target.value)}
                className="pg-input"
              />
            </div>
          </div>

          <div>
            <label className="pg-label">Default Pro-Rata Divisor (for new check-ins)</label>
            <select
              value={divisorMode}
              onChange={(e) => setDivisorMode(e.target.value)}
              className="pg-input font-semibold"
            >
              <option value="STANDARD_30">Standard 30-Day Month (Rent ÷ 30)</option>
              <option value="ACTUAL_DAYS">Actual Days in Month (28/29/30/31)</option>
            </select>
          </div>

          <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 font-semibold text-emerald-900">
            <input
              type="checkbox"
              checked={autoWhatsApp}
              onChange={(e) => setAutoWhatsApp(e.target.checked)}
              className="h-4 w-4 accent-emerald-700"
            />
            <span>Auto-open WhatsApp confirmation when a bill is Paid</span>
          </label>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="pg-label">Daily Min (₹)</label>
              <input
                type="number"
                value={dailyMin}
                onChange={(e) => setDailyMin(e.target.value)}
                className="pg-input font-bold"
              />
            </div>
            <div>
              <label className="pg-label">Daily Default (₹)</label>
              <input
                type="number"
                value={dailyDefault}
                onChange={(e) => setDailyDefault(e.target.value)}
                className="pg-input font-bold"
              />
            </div>
            <div>
              <label className="pg-label">Daily Max (₹)</label>
              <input
                type="number"
                value={dailyMax}
                onChange={(e) => setDailyMax(e.target.value)}
                className="pg-input font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="pg-label">Default Deposit</label>
              <input
                type="number"
                value={defaultDep}
                onChange={(e) => setDefaultDep(e.target.value)}
                className="pg-input font-bold"
              />
            </div>
            <div>
              <label className="pg-label">Admin PIN</label>
              <input
                type="text"
                value={adminPin}
                onChange={(e) => setAdminPin(e.target.value)}
                className="pg-input font-mono font-bold"
              />
            </div>
            <div>
              <label className="pg-label">Staff PIN</label>
              <input
                type="text"
                value={staffPin}
                onChange={(e) => setStaffPin(e.target.value)}
                className="pg-input font-mono font-bold"
              />
            </div>
          </div>

          <button type="submit" disabled={busy} className="pg-btn-primary">
            <CheckCircle2 className="h-4 w-4" />
            <span>{busy ? 'Saving...' : 'Save Admin Settings'}</span>
          </button>
        </form>
      )}

      {message && (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {message}
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}