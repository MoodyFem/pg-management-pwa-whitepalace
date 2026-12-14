import React, { useState } from 'react';
import { ModalSheet } from './ModalSheet.jsx';
import { updateRoomSharingAndRates, updateUtilityUnit } from '../services/ledgerActions.js';

/**
 * Admin-only modal to dynamically switch room sharing capacity (1–4)
 * and update monthly rent pricing tiers.
 * @param {object} props
 */
export function EditRoomSharingModal({
  unit,
  beds,
  activeStays,
  reservedBookings,
  role,
  onClose
}) {
  const [capacity, setCapacity] = useState(Number(unit.sharing_capacity || 2));
  const [rent1, setRent1] = useState(Number(unit.rent_1_sharing));
  const [rent2, setRent2] = useState(Number(unit.rent_2_sharing));
  const [rent3, setRent3] = useState(Number(unit.rent_3_sharing));
  const [rent4, setRent4] = useState(Number(unit.rent_4_sharing));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await updateRoomSharingAndRates({
        role,
        unit,
        beds,
        activeStays,
        reservedBookings,
        newCapacity: capacity,
        rent1,
        rent2,
        rent3,
        rent4
      });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open
      onClose={onClose}
      title={`Configure ${unit.name}`}
      subtitle="Admin: 1–4 Sharing & Rent Tiers"
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <label className="pg-label">Active Sharing Capacity</label>
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 3, 4].map((cap) => (
              <button
                key={cap}
                type="button"
                onClick={() => setCapacity(cap)}
                className={`tap-target rounded-xl border text-xs font-extrabold ${
                  capacity === cap
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {cap}-Share
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {[
            ['1-Sharing (₹)', rent1, setRent1],
            ['2-Sharing (₹)', rent2, setRent2],
            ['3-Sharing (₹)', rent3, setRent3],
            ['4-Sharing (₹)', rent4, setRent4]
          ].map(([label, val, setter]) => (
            <div key={label}>
              <label className="pg-label">{label}</label>
              <input
                type="number"
                min="0"
                value={val}
                onChange={(e) => setter(e.target.value)}
                className="pg-input font-bold"
                required
              />
            </div>
          ))}
        </div>

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </p>
        )}

        <button type="submit" disabled={busy} className="pg-btn-primary">
          {busy ? 'Saving...' : 'Update Room Configuration'}
        </button>
      </form>
    </ModalSheet>
  );
}

/**
 * Admin-only modal to edit non-rentable utility / staff space details and asset notes.
 * @param {object} props
 */
export function EditUtilityModal({ unit, role, onClose }) {
  const [name, setName] = useState(unit.name);
  const [staffName, setStaffName] = useState(unit.assigned_staff_name || '');
  const [notes, setNotes] = useState(unit.assets_notes || '');
  const [busy, setBusy] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateUtilityUnit({
        role,
        unit,
        name: name.trim(),
        assignedStaffName: staffName.trim(),
        assetsNotes: notes.trim()
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet open onClose={onClose} title={`Edit ${unit.name}`} subtitle="Non-Rentable Facility">
      <form onSubmit={handleSave} className="space-y-3">
        <div>
          <label className="pg-label">Space Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="pg-input"
            required
          />
        </div>
        {unit.unit_type === 'STAFF_ROOM' && (
          <div>
            <label className="pg-label">Assigned Staff Name</label>
            <input
              type="text"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              className="pg-input"
            />
          </div>
        )}
        <div>
          <label className="pg-label">Assets &amp; Notes</label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-teal-600 focus:outline-none"
          />
        </div>
        <button type="submit" disabled={busy} className="pg-btn-primary">
          {busy ? 'Saving...' : 'Save Space Details'}
        </button>
      </form>
    </ModalSheet>
  );
}