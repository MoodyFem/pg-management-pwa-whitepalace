import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ModalSheet } from './ModalSheet.jsx';
import { updateRoomCapacityAndSharing } from '../services/roomActions.js';
import { deleteUnitAdmin, updateUtilityUnit } from '../services/ledgerActions.js';

/**
 * Admin-only modal to configure Physical Room Capacity (max_capacity: 1–6),
 * Dynamic Sharing Mode (active_sharing: 1..max_capacity), room number/order,
 * per-bed monthly rent, or remove an empty room.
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
  const initialMaxCap = Number(unit.max_capacity || 4);
  const initialActiveSharing = Math.min(
    initialMaxCap,
    Number(unit.active_sharing || unit.sharing_capacity || 2)
  );

  const getRentForSharing = (shareCount, r1, r2, r3, r4) => {
    if (shareCount === 1) return r1;
    if (shareCount === 2) return r2;
    if (shareCount === 3) return r3;
    return r4;
  };

  const [unitNumber, setUnitNumber] = useState(unit.unit_number || '');
  const [unitName, setUnitName] = useState(unit.name || '');
  const [sortOrder, setSortOrder] = useState(String(unit.sort_order ?? 100));
  const [maxCapacity, setMaxCapacity] = useState(initialMaxCap);
  const [activeSharing, setActiveSharing] = useState(initialActiveSharing);
  const [rent1, setRent1] = useState(Number(unit.rent_1_sharing));
  const [rent2, setRent2] = useState(Number(unit.rent_2_sharing));
  const [rent3, setRent3] = useState(Number(unit.rent_3_sharing));
  const [rent4, setRent4] = useState(Number(unit.rent_4_sharing));
  const [perBedRent, setPerBedRent] = useState(
    getRentForSharing(
      initialActiveSharing,
      Number(unit.rent_1_sharing),
      Number(unit.rent_2_sharing),
      Number(unit.rent_3_sharing),
      Number(unit.rent_4_sharing)
    )
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleUnitNumberChange = (val) => {
    const prevAutoName = `Room ${unitNumber}`;
    setUnitNumber(val);
    if (!unitName || unitName === prevAutoName) {
      setUnitName(val ? `Room ${val}` : '');
    }
  };

  const handleMaxCapacityChange = (newMax) => {
    setMaxCapacity(newMax);
    if (activeSharing > newMax) {
      setActiveSharing(newMax);
      setPerBedRent(getRentForSharing(newMax, rent1, rent2, rent3, rent4));
    }
  };

  const handleActiveSharingChange = (newShare) => {
    setActiveSharing(newShare);
    setPerBedRent(getRentForSharing(newShare, rent1, rent2, rent3, rent4));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await updateRoomCapacityAndSharing({
        role,
        unitId: unit.id,
        maxCapacity,
        activeSharing,
        defaultMonthlyRent: Number(perBedRent),
        unitNumber,
        unitName,
        sortOrder: Number(sortOrder || 100),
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

  const handleDeleteRoom = async () => {
    setError('');
    setBusy(true);
    try {
      await deleteUnitAdmin({ role, unit, activeStays, reservedBookings });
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
      subtitle="Admin: Physical Capacity, Active Sharing & Per-Bed Rent"
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-4 gap-2">
          <div>
            <label className="pg-label">Room #</label>
            <input
              type="text"
              value={unitNumber}
              onChange={(e) => handleUnitNumberChange(e.target.value)}
              placeholder="1 / 12 / 101"
              className="pg-input font-bold"
              required
            />
          </div>
          <div className="col-span-2">
            <label className="pg-label">Display Name</label>
            <input
              type="text"
              value={unitName}
              onChange={(e) => setUnitName(e.target.value)}
              placeholder="Room 101"
              className="pg-input font-bold"
              required
            />
          </div>
          <div>
            <label className="pg-label">Order #</label>
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="pg-input font-bold"
            />
          </div>
        </div>

        {/* Physical Room Capacity (1-6) */}
        <div>
          <label className="pg-label">Physical Room Capacity (Max Beds)</label>
          <div className="grid grid-cols-6 gap-1.5">
            {[1, 2, 3, 4, 5, 6].map((cap) => (
              <button
                key={cap}
                type="button"
                onClick={() => handleMaxCapacityChange(cap)}
                className={`tap-target rounded-xl border text-xs font-extrabold ${
                  maxCapacity === cap
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {cap}
              </button>
            ))}
          </div>
        </div>

        {/* Active Sharing Mode (1..maxCapacity) */}
        <div>
          <label className="pg-label">
            Current Sharing Mode (1 to {maxCapacity} beds active)
          </label>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {Array.from({ length: maxCapacity }, (_, i) => i + 1).map((share) => (
              <button
                key={share}
                type="button"
                onClick={() => handleActiveSharingChange(share)}
                className={`tap-target rounded-xl border text-xs font-extrabold ${
                  activeSharing === share
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {share === 1 ? 'Single' : `${share}-Share`}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="pg-label">
            Per-Bed Monthly Rent for {activeSharing === 1 ? 'Single Share' : `${activeSharing}-Share`} (₹)
          </label>
          <input
            type="number"
            min="0"
            value={perBedRent}
            onChange={(e) => setPerBedRent(e.target.value)}
            className="pg-input font-bold"
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
          {[
            ['1-Share Tier (₹)', rent1, setRent1],
            ['2-Share Tier (₹)', rent2, setRent2],
            ['3-Share Tier (₹)', rent3, setRent3],
            ['4+ Share Tier (₹)', rent4, setRent4]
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
          {busy ? 'Saving...' : 'Update Capacity & Sharing'}
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={handleDeleteRoom}
          className="pg-btn-secondary w-full border-rose-200 text-rose-600"
        >
          <Trash2 className="h-3.5 w-3.5" /> Remove Empty Room
        </button>
      </form>
    </ModalSheet>
  );
}

/**
 * Admin-only modal to edit non-rentable utility / staff space details, numbering, and asset notes.
 * @param {object} props
 */
export function EditUtilityModal({ unit, role, onClose }) {
  const [unitNumber, setUnitNumber] = useState(unit.unit_number || '');
  const [name, setName] = useState(unit.name);
  const [sortOrder, setSortOrder] = useState(String(unit.sort_order ?? 100));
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
        unitNumber,
        name: name.trim(),
        assignedStaffName: staffName.trim(),
        assetsNotes: notes.trim(),
        sortOrder: Number(sortOrder || 100)
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet open onClose={onClose} title={`Edit ${unit.name}`} subtitle="Non-Rentable Facility">
      <form onSubmit={handleSave} className="space-y-3">
        <div className="grid grid-cols-4 gap-2">
          <div>
            <label className="pg-label">Code #</label>
            <input
              type="text"
              value={unitNumber}
              onChange={(e) => setUnitNumber(e.target.value)}
              className="pg-input font-bold"
              required
            />
          </div>
          <div className="col-span-2">
            <label className="pg-label">Space Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="pg-input"
              required
            />
          </div>
          <div>
            <label className="pg-label">Order #</label>
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="pg-input font-bold"
            />
          </div>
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