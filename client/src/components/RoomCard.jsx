import React from 'react';
import { BedDouble, CalendarClock, Clock, Settings2, Sun, User } from 'lucide-react';
import { formatINR, formatShortDate } from '../domain/formatters.js';

/**
 * Color-coded rentable room card showing active sharing mode + physical max capacity
 * (e.g., "Single Share (Cap: 4)" or "2-Share (Cap: 4)"), occupancy counts strictly
 * over is_active = 1 beds, per-bed tariff, and interactive bed slots.
 * @param {object} props
 */
export function RoomCard({
  unit,
  beds,
  bedStatusById,
  isAdmin,
  onSelectVacantBed,
  onSelectOccupiedBed,
  onEditUnit
}) {
  const activeBeds = beds.filter((b) => Number(b.is_active) === 1);
  const occupiedCount = activeBeds.filter((b) => bedStatusById[b.id]?.occupied).length;
  const dailyCount = activeBeds.filter(
    (b) => bedStatusById[b.id]?.occupancyType === 'DAILY'
  ).length;

  const activeSharing = Number(unit.active_sharing || unit.sharing_capacity || activeBeds.length || 2);
  const maxCapacity = Number(unit.max_capacity || Math.max(beds.length, activeSharing, 2));

  const sharingLabel =
    activeSharing === 1
      ? `Single Share (Cap: ${maxCapacity})`
      : `${activeSharing}-Share (Cap: ${maxCapacity})`;

  const badge =
    occupiedCount === 0
      ? { label: 'Vacant', cls: 'bg-emerald-100 text-emerald-800' }
      : occupiedCount === activeBeds.length
      ? { label: 'Full', cls: 'bg-slate-200 text-slate-800' }
      : { label: 'Partial', cls: 'bg-amber-100 text-amber-800' };

  const tierRent =
    activeSharing === 1
      ? unit.rent_1_sharing
      : activeSharing === 2
      ? unit.rent_2_sharing
      : activeSharing === 3
      ? unit.rent_3_sharing
      : unit.rent_4_sharing;

  return (
    <div className="pg-card">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <h3 className="text-sm font-extrabold text-slate-900">{unit.name}</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
            {sharingLabel}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
            {badge.label} ({occupiedCount}/{activeBeds.length})
          </span>
          {dailyCount > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
              <Sun className="h-2.5 w-2.5" /> {dailyCount} Daily
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold text-teal-800">{formatINR(tierRent)}/bed</span>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onEditUnit(unit)}
              className="tap-target flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-2 text-slate-600"
              title="Configure Room Capacity, Sharing & Rates"
            >
              <Settings2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {activeBeds.map((bed) => {
          const bs = bedStatusById[bed.id];
          const stay = bs?.activeStay;
          const nextBk = bs?.nextBooking;

          if (stay) {
            const isDaily = stay.stay_type === 'DAILY';
            const inGrace = Boolean(stay.inGracePeriod);

            return (
              <button
                key={bed.id}
                type="button"
                onClick={() => onSelectOccupiedBed(unit, bed, bs)}
                className={`tap-target flex flex-col items-start rounded-xl border p-2.5 text-left transition active:scale-[0.98] ${
                  inGrace
                    ? 'border-amber-300 bg-amber-50/70'
                    : isDaily
                    ? 'border-sky-300 bg-sky-50'
                    : 'border-teal-300 bg-teal-50/70'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700">{bed.bed_label}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold text-white ${
                      inGrace ? 'bg-amber-600' : isDaily ? 'bg-sky-600' : 'bg-teal-700'
                    }`}
                  >
                    {inGrace ? 'GRACE' : isDaily ? 'DAILY' : 'MONTHLY'}
                  </span>
                </div>
                <p className="mt-1 flex w-full items-center gap-1 truncate text-xs font-bold text-slate-900">
                  <User className="h-3 w-3 shrink-0" />
                  <span className="truncate">{stay.tenant_name}</span>
                </p>
                {inGrace ? (
                  <p className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-amber-800">
                    <Clock className="h-2.5 w-2.5" /> Grace till{' '}
                    {formatShortDate(stay.grace_until_date)}
                  </p>
                ) : (
                  <p className="mt-0.5 text-[10px] text-slate-600">
                    {isDaily
                      ? `Out ${formatShortDate(stay.expected_checkout_date)}`
                      : formatINR(stay.monthly_rent)}
                  </p>
                )}
              </button>
            );
          }

          return (
            <button
              key={bed.id}
              type="button"
              onClick={() => onSelectVacantBed(unit, bed, bs)}
              className={`tap-target flex flex-col items-start rounded-xl border p-2.5 text-left transition active:scale-[0.98] ${
                nextBk
                  ? 'border-indigo-300 bg-indigo-50/60'
                  : 'border-emerald-300 bg-emerald-50/60'
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <span className="text-[11px] font-bold text-slate-700">{bed.bed_label}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold text-white ${
                    nextBk ? 'bg-indigo-600' : 'bg-emerald-600'
                  }`}
                >
                  {nextBk ? 'RESERVED' : 'FREE'}
                </span>
              </div>
              {nextBk ? (
                <p className="mt-1 flex w-full items-center gap-1 text-[11px] font-semibold text-indigo-900">
                  <CalendarClock className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {nextBk.tenant_name} ({formatShortDate(nextBk.expected_checkin_date)})
                  </span>
                </p>
              ) : (
                <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-emerald-800">
                  <BedDouble className="h-3.5 w-3.5" /> Allocate
                </p>
              )}
              <p className="mt-0.5 text-[10px] text-slate-500">Monthly • Daily • Advance</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}