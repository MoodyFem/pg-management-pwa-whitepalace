import React, { useMemo } from 'react';
import {
  BedDouble,
  CalendarCheck,
  Clock,
  IndianRupee,
  Share2,
  Sun,
  TrendingUp
} from 'lucide-react';
import { formatDateDisplay, formatINR, formatShortDate, todayISO } from '../domain/formatters.js';
import { buildInvoiceWhatsAppText, openWhatsAppShare } from '../domain/whatsapp.js';

const STATUS_BADGE = {
  OVERDUE: { label: 'Overdue', cls: 'bg-rose-100 text-rose-700' },
  DUE_TODAY: { label: 'Due Today', cls: 'bg-orange-100 text-orange-800' },
  DUE_SOON: { label: 'Due Soon', cls: 'bg-amber-100 text-amber-800' },
  PARTIAL: { label: 'Partial', cls: 'bg-amber-100 text-amber-800' },
  SCHEDULED: { label: 'Scheduled', cls: 'bg-slate-200 text-slate-700' },
  PAID: { label: 'Paid', cls: 'bg-emerald-100 text-emerald-800' }
};

function formatRoomAndBed(unit, bed) {
  const rawUnit = unit?.name || (unit?.unit_number ? `Room ${unit.unit_number}` : 'Room');
  const roomLabel = /^room\b/i.test(rawUnit) ? rawUnit : `Room ${rawUnit}`;
  const rawBed = bed?.bed_label || 'Bed';
  const bedLabel = /^bed\b/i.test(rawBed) ? rawBed : `Bed ${rawBed}`;
  return `${roomLabel} • ${bedLabel}`;
}

/**
 * Due-date and daily-checkout centric Dashboard.
 * Includes Admin Monthly Collection Progress Bar + Occupancy %,
 * Notice Period Vacancy Forecast, Staff-masked Total Due, and accurate Room • Bed labels.
 * @param {object} props
 */
export function DashboardTab({ data, role, onNavigateTab, onQuickPayInvoice }) {
  const isAdmin = role === 'ADMIN';
  const today = todayISO();
  const currentMonthPrefix = today.slice(0, 7);
  const { stats, enrichedInvoices, stays, bookings, tenantById, unitById, bedById, settingsMap } =
    data;

  const dueInvoices = useMemo(
    () =>
      enrichedInvoices
        .filter((inv) => inv.balance > 0 && inv.status !== 'VOID')
        .sort((a, b) => a.due_date.localeCompare(b.due_date)),
    [enrichedInvoices]
  );

  const totalReceivable = useMemo(
    () => dueInvoices.reduce((acc, inv) => acc + inv.balance, 0),
    [dueInvoices]
  );

  const collectionStats = useMemo(() => {
    const monthInvoices = enrichedInvoices.filter(
      (inv) =>
        inv.status !== 'VOID' &&
        (String(inv.due_date || '').startsWith(currentMonthPrefix) ||
          String(inv.period_start || '').startsWith(currentMonthPrefix))
    );
    const expected = monthInvoices.reduce((acc, inv) => acc + Number(inv.net_payable || 0), 0);
    const collected = monthInvoices.reduce(
      (acc, inv) => acc + Math.min(Number(inv.net_payable || 0), Number(inv.amount_paid || 0)),
      0
    );
    const collectionPct = expected > 0 ? Math.min(100, Math.round((collected / expected) * 100)) : 0;
    const occupiedBeds = Math.max(0, stats.totalActiveBeds - stats.vacantBedsCount);
    const occupancyPct =
      stats.totalActiveBeds > 0 ? Math.round((occupiedBeds / stats.totalActiveBeds) * 100) : 0;

    return { expected, collected, collectionPct, occupiedBeds, occupancyPct };
  }, [enrichedInvoices, currentMonthPrefix, stats.totalActiveBeds, stats.vacantBedsCount]);

  const noticeForecast = useMemo(() => {
    return stays
      .filter(
        (s) =>
          String(s.status || '').toUpperCase() === 'ACTIVE' &&
          ((s.stay_type === 'MONTHLY' && s.expected_checkout_date) ||
            (s.grace_until_date && s.grace_until_date >= today))
      )
      .map((s) => ({
        ...s,
        forecastDate: s.expected_checkout_date || s.grace_until_date,
        tenant: tenantById[s.tenant_id],
        unit: unitById[s.unit_id],
        bed: bedById[s.bed_id]
      }))
      .sort((a, b) => String(a.forecastDate || '').localeCompare(String(b.forecastDate || '')));
  }, [stays, today, tenantById, unitById, bedById]);

  const dailyCheckoutsToday = useMemo(
    () =>
      stays
        .filter(
          (s) =>
            s.stay_type === 'DAILY' &&
            s.status === 'ACTIVE' &&
            s.expected_checkout_date &&
            s.expected_checkout_date <= today
        )
        .map((s) => ({
          ...s,
          tenant: tenantById[s.tenant_id],
          unit: unitById[s.unit_id],
          bed: bedById[s.bed_id]
        })),
    [stays, today, tenantById, unitById, bedById]
  );

  const upcomingAdvances = useMemo(
    () =>
      bookings
        .filter((b) => b.status === 'RESERVED')
        .sort((a, b) => a.expected_checkin_date.localeCompare(b.expected_checkin_date))
        .slice(0, 5)
        .map((b) => ({
          ...b,
          tenant: tenantById[b.tenant_id],
          unit: unitById[b.unit_id],
          bed: bedById[b.bed_id]
        })),
    [bookings, tenantById, unitById, bedById]
  );

  return (
    <div className="space-y-4">
      <div className={`grid gap-2.5 ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <button
          type="button"
          onClick={() => onNavigateTab('rooms')}
          className="pg-card tap-target w-full text-left transition active:scale-[0.99]"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Vacant Beds</span>
            <BedDouble className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">
            {stats.vacantBedsCount}
            <span className="text-sm font-medium text-slate-400"> / {stats.totalActiveBeds}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {stats.occupiedMonthlyCount} Monthly • {stats.occupiedDailyCount} Daily
          </p>
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={() => onNavigateTab('payments')}
            className="pg-card tap-target text-left transition active:scale-[0.99]"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Total Due</span>
              <IndianRupee className="h-4 w-4 text-rose-600" />
            </div>
            <p className="mt-1 text-2xl font-extrabold text-rose-700">
              {formatINR(totalReceivable)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {stats.overdueInvoicesCount} Overdue • {dueInvoices.length} Open
            </p>
          </button>
        )}
      </div>

      {/* Admin-only Monthly Collection & Occupancy Progress Bar */}
      {isAdmin && (
        <section className="pg-card space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900">Monthly Collection Progress</span>
            <span className="font-extrabold text-teal-800">
              {collectionStats.collectionPct}% Collected
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-teal-600 transition-all"
              style={{ width: `${collectionStats.collectionPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-600">
            <span>
              Collected <strong>{formatINR(collectionStats.collected)}</strong> of{' '}
              {formatINR(collectionStats.expected)}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
              Occupancy {collectionStats.occupancyPct}%
            </span>
          </div>
        </section>
      )}

      {/* Notice Period / Grace Vacancy Forecast */}
      {noticeForecast.length > 0 && (
        <section className="pg-card">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
              <Clock className="h-4 w-4 text-amber-600" /> Notice / Grace Vacancy Forecast
            </h2>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
              {noticeForecast.length}
            </span>
          </div>
          <div className="space-y-1.5">
            {noticeForecast.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-900">{s.tenant?.full_name}</p>
                  <p className="text-[11px] text-slate-600">{formatRoomAndBed(s.unit, s.bed)}</p>
                </div>
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                  Vacating {formatShortDate(s.forecastDate)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="pg-card">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Sun className="h-4 w-4 text-sky-600" /> Today&apos;s Daily Checkouts
          </h2>
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800">
            {dailyCheckoutsToday.length}
          </span>
        </div>
        {dailyCheckoutsToday.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
            No daily stay checkouts due today ({formatDateDisplay(today)}).
          </p>
        ) : (
          <div className="space-y-2">
            {dailyCheckoutsToday.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-900">
                    {s.tenant?.full_name || 'Guest'}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {formatRoomAndBed(s.unit, s.bed)} • Due{' '}
                    {formatShortDate(s.expected_checkout_date)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab('rooms')}
                  className="pg-btn-secondary border-sky-700 bg-sky-700 text-white"
                >
                  Manage
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="pg-card">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Clock className="h-4 w-4 text-amber-600" /> Upcoming &amp; Overdue Rent
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab('payments')}
            className="tap-target px-1 text-xs font-bold text-teal-700"
          >
            View All →
          </button>
        </div>
        {dueInvoices.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800">
            <TrendingUp className="h-4 w-4" /> All rent &amp; daily stay bills are settled!
          </div>
        ) : (
          <div className="space-y-2.5">
            {dueInvoices.slice(0, 6).map((inv) => {
              const isPartial = Number(inv.amount_paid || 0) > 0 && Number(inv.balance || 0) > 0;
              const badge =
                STATUS_BADGE[isPartial ? 'PARTIAL' : inv.computedStatus] || STATUS_BADGE.SCHEDULED;
              const isOverdue = inv.computedStatus === 'OVERDUE';
              return (
                <div
                  key={inv.id}
                  className={`rounded-xl border p-3 ${
                    isOverdue ? 'border-rose-200 bg-rose-50/50' : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {inv.tenant_name}
                        <span
                          className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {inv.unit_name} ({inv.bed_label}) • Due {formatDateDisplay(inv.due_date)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {formatShortDate(inv.period_start)} – {formatShortDate(inv.period_end)} (
                        {inv.total_days}d)
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-extrabold text-slate-900">
                        {formatINR(inv.balance)}
                      </p>
                      <p className="text-[10px] text-slate-500">of {formatINR(inv.net_payable)}</p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => onQuickPayInvoice(inv)}
                      className="pg-btn-primary py-1.5 text-xs"
                    >
                      Log Payment
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openWhatsAppShare({
                          phone: inv.tenant_phone,
                          message: buildInvoiceWhatsAppText({
                            pgName: settingsMap.pg_name,
                            tenantName: inv.tenant_name,
                            roomLabel: inv.unit_name,
                            bedLabel: inv.bed_label,
                            invoice: inv
                          })
                        })
                      }
                      className="pg-btn-secondary border-emerald-200 text-emerald-700"
                    >
                      <Share2 className="h-3.5 w-3.5" /> WhatsApp
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="pg-card">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <CalendarCheck className="h-4 w-4 text-indigo-600" /> Upcoming Advance Check-ins
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab('bookings')}
            className="tap-target px-1 text-xs font-bold text-teal-700"
          >
            Bookings →
          </button>
        </div>
        {upcomingAdvances.length === 0 ? (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
            No upcoming advance bookings reserved.
          </p>
        ) : (
          <div className="space-y-1.5">
            {upcomingAdvances.map((bk) => (
              <div
                key={bk.id}
                className="flex items-center justify-between rounded-xl bg-indigo-50/50 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-900">{bk.tenant?.full_name}</p>
                  <p className="text-[11px] text-slate-600">
                    {formatRoomAndBed(bk.unit, bk.bed)} •{' '}
                    {formatShortDate(bk.expected_checkin_date)}
                  </p>
                </div>
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                  Token {formatINR(bk.advance_token_amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}