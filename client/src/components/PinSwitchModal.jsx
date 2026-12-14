import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { ModalSheet } from './ModalSheet.jsx';
import { syncEngine } from '../sync/syncEngine.js';

/**
 * PIN-based Role Switcher modal (Super Admin vs Staff) and live WebSocket device presence list.
 * @param {object} props
 * @param {boolean} props.open
 * @param {Function} props.onClose
 * @param {object} props.syncState
 */
export function PinSwitchModal({ open, onClose, syncState }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await syncEngine.switchPin(pin.trim());
      if (!res.ok) {
        setError(res.error || 'Invalid PIN');
      } else {
        setPin('');
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Role & Device Access"
      subtitle={`Current role: ${syncState.role === 'ADMIN' ? 'Super Admin' : 'Staff / Co-Manager'}`}
    >
      <div className="space-y-4">
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Default PINs: Staff <code className="rounded bg-white px-1 font-mono">1234</code> • Admin{' '}
          <code className="rounded bg-white px-1 font-mono">9999</code> (Max 1 Admin + 4 Staff online)
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="pg-label">Enter Passcode PIN</label>
            <div className="relative">
              <Lock className="absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter PIN"
                className="pg-input pl-10 font-bold tracking-widest"
                required
              />
            </div>
          </div>
          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy || !pin} className="pg-btn-primary">
            {busy ? 'Switching...' : 'Unlock & Sync Role'}
          </button>
        </form>

        <div className="border-t border-slate-200 pt-3">
          <p className="mb-1.5 text-xs font-bold text-slate-700">
            Connected Devices ({syncState.activeUsers.length}/5)
          </p>
          {syncState.activeUsers.length === 0 ? (
            <p className="text-xs text-slate-400">Offline or no WebSocket devices connected.</p>
          ) : (
            <ul className="space-y-1">
              {syncState.activeUsers.map((u) => (
                <li
                  key={u.device_id}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                >
                  <span className="font-mono text-[11px] text-slate-600">
                    {u.device_id.slice(0, 8)}
                    {u.device_id === syncState.deviceId ? ' (You)' : ''}
                  </span>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                    {u.role}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ModalSheet>
  );
}