import React from 'react';
import { Coffee, Users, Utensils, Wrench } from 'lucide-react';

/**
 * Displays non-rentable common/utility spaces (Dining, Kitchen, Utility, Staff Room)
 * with assigned staff or asset notes and an Admin-only Edit button.
 * @param {object} props
 * @param {object} props.unit
 * @param {boolean} props.isAdmin
 * @param {Function} props.onEdit
 */
export function UtilitySpaceCard({ unit, isAdmin, onEdit }) {
  const Icon =
    unit.unit_type === 'DINING'
      ? Coffee
      : unit.unit_type === 'KITCHEN'
      ? Utensils
      : unit.unit_type === 'STAFF_ROOM'
      ? Users
      : Wrench;

  return (
    <div className="flex items-start justify-between gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-100/80 p-3.5">
      <div className="flex items-start gap-2.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 shadow-sm">
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-bold text-slate-800">{unit.name}</h3>
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
              Non-Rentable
            </span>
          </div>
          {unit.assigned_staff_name && (
            <p className="mt-0.5 text-xs font-semibold text-teal-800">
              Staff: {unit.assigned_staff_name}
            </p>
          )}
          {unit.assets_notes && (
            <p className="mt-0.5 text-xs text-slate-600">{unit.assets_notes}</p>
          )}
        </div>
      </div>

      {isAdmin && (
        <button type="button" onClick={() => onEdit(unit)} className="pg-btn-secondary">
          Edit
        </button>
      )}
    </div>
  );
}