import React, { useMemo, useState } from 'react';
import { CalendarPlus, CheckCircle, Clock, Phone, XCircle } from 'lucide-react';
import { formatDateDisplay, formatINR, todayISO } from '../domain/formatters.js';
import { allocateDailyStay, allocateMonthlyTenant } from '../services/stayActions.js';
import { cancelAdvanceBooking } from '../services/ledgerActions.js';
import { CheckInModal } from '../components/CheckInModal.jsx';
import { ModalSheet } from '../components/ModalSheet.jsx';

function formatRoomAndBed(unit, bed, fallbackUnit = '', fallbackBed = '') {
  const rawUnit = unit?.name || fallbackUnit || (unit?.unit_number ? `Room ${unit.unit_number}` : 'Room');
  const roomLabel = /^room\b/i.test(rawUnit) ? rawUnit : `Room ${rawUnit}`;
  const rawBed = bed?.bed_label || fallbackBed || 'Bed';
  const bedLabel = /^bed\b/i.test(rawBed) ? rawBed : `Bed ${rawBed}`;
  return `${roomLabel} • ${bedLabel}`;
}

/**
 * Unified Bookings & Stays hub showing Active Check-ins (Monthly/Daily),
 * Reserved Advance Bookings, Converted, and Cancelled records with accurate
 * Room <unit> • Bed <label> display and explicit deposit balance handling.
 * @param {object} props
 */
export function BookingsTab({ data, role }) {
  const [filterStatus, setFilterStatus] = useState('ACTIVE');
  const [pickBedOpen, setPickBedOpen] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [convertTarget, setConvertTarget] = useState(null);
  const [creditTarget, setCreditTarget] = useState('DEPOSIT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const today = todayISO();

  const activeStays = useMemo(() => {
    return data.stays
      .filter((s) => String(s.status || '').toUpperCase() === 'ACTIVE')
      .map((s) => ({
        ...s,
        tenant: data.tenantById[s.tenant_id],
        unit: data.unitById[s.unit_id],
        bed: data.bedById[s.bed_id],
        inGracePeriod: Boolean(s.grace_until_date && s.grace_until_date >= today)
      }));
  }, [data.stays, data.tenantById, data.unitById, data.bedById, today]);

  const enrichedBookings = useMemo(() => {
    return data.bookings.map((b) => ({
      ...b,
      status: String(b.status || '').toUpperCase(),
      tenant: data.tenantById[b.tenant_id],
      unit: data.unitById[b.unit_id],
      bed: data.bedById[b.bed_id]
    }));
  }, [data.bookings, data.tenantById, data.unitById, data.bedById]);

  const filteredBookings = useMemo(() => {
    if (filterStatus === 'ACTIVE') return [];
    if (filterStatus === 'ALL') return enrichedBookings;
    return enrichedBookings.filter((b) => b.status === filterStatus);
  }, [enrichedBookings, filterStatus]);

  const visibleActiveStays = useMemo(() => {
    if (filterStatus === 'ACTIVE' || filterStatus === 'ALL') return activeStays;
    return [];
  }, [activeStays, filterStatus]);

  const counts = useMemo(() => {
    return {
      ACTIVE: activeStays.length,
      RESERVED: enrichedBookings.filter((b) => b.status === 'RESERVED').length,
      CONVERTED: enrichedBookings.filter((b) => b.status === 'CONVERTED').length,
      CANCELLED: enrichedBookings.filter((b) => b.status === 'CANCELLED').length,
      ALL: activeStays.length + enrichedBookings.length
    };
  }, [activeStays.length, enrichedBookings]);

  const activeBeds = useMemo(() => {
    const list = [];
    for (const unit of data.units) {
      if (Number(unit.is_rentable) !== 1) continue;
      for (const bed of (data.bedsByUnitId[unit.id] || []).filter(
        (b) => Number(b.is_active) === 1
      )) {
        list.push({ unit, bed, bedStatus: data.bedStatusById[bed.id] });
      }
    }
    return list;
  }, [data.units, data.bedsByUnitId, data.bedStatusById]);

  const handleConvert = async () => {
    if (!convertTarget) return;
    setError('');
    setBusy(true);
    try {
      const bk = convertTarget;
      const token = Number(bk.advance_token_amount || 0);
      const settings = data.settingsMap || {};
      const bs = data.bedStatusById[bk.bed_id];

      if (bk.booking_type === 'DAILY') {
        await allocateDailyStay({
          role,
          unit: bk.unit,
          bed: bk.bed,
          tenantId: bk.tenant.id,
          tenantData: bk.tenant,
          checkInDate: todayISO(),
          expectedCheckoutDate: bk.expected_checkout_date || todayISO(),
          dailyRate: Number(bk.agreed_daily_rate || settings.daily_rate_default || 400),
          dailyRateMin: Number(settings.daily_rate_min || 300),
          dailyRateMax: Number(settings.daily_rate_max || 500),
          keyDepositExpected: Number(bk.agreed_deposit || 0),
          keyDepositPaidNow: creditTarget === 'DEPOSIT' ? token : 0,
          rentPaidNow: creditTarget === 'RENT' ? token : 0,
          paymentMode: bk.advance_payment_mode || 'UPI',
          transactionRef: bk.advance_reference || '',
          bookingId: bk.id,
          pgName: settings.pg_name || 'White Palace Executive Ladies PG',
          activeStay: bs?.activeStay,
          reservedBookings: bs?.reservedBookings || []
        });
      } else {
        await allocateMonthlyTenant({
          role,
          unit: bk.unit,
          bed: bk.bed,
          tenantId: bk.tenant.id,
          tenantData: bk.tenant,
          checkInDate: todayISO(),
          billingCycleDay: Number(bk.billing_cycle_day || 1),
          monthlyRent: Number(bk.agreed_monthly_rent || bk.unit.rent_2_sharing),
          securityDepositExpected: Number(bk.agreed_deposit || 0),
          securityDepositPaidNow: creditTarget === 'DEPOSIT' ? token : 0,
          rentPaidNow: creditTarget === 'RENT' ? token : 0,
          paymentMode: bk.advance_payment_mode || 'UPI',
          transactionRef: bk.advance_reference || '',
          divisorMode: settings.prorata_divisor_mode || 'STANDARD_30',
          bookingId: bk.id,
          pgName: settings.pg_name || 'White Palace Executive Ladies PG',
          activeStay: bs?.activeStay,
          reservedBookings: bs?.reservedBookings || []
        });
      }
      setConvertTarget(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const tabs = [
    { id: 'ACTIVE', label: `Active (${counts.ACTIVE})` },
    { id: 'RESERVED', label: `Reserved (${counts.RESERVED})` },
    { id: 'CONVERTED', label: `Converted (${counts.CONVERTED})` },
    { id: 'CANCELLED', label: `Cancelled (${counts.CANCELLED})` },
    { id: 'ALL', label: `All (${counts.ALL})` }
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterStatus(t.id)}
              className={`tap-target shrink-0 rounded-lg px-2 text-xs font-bold ${
                filterStatus === t.id ? 'bg-teal-700 text-white' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setPickBedOpen(true)}
          className="pg-btn-primary w-auto shrink-0 px-3.5 text-xs"
        >
          <CalendarPlus className="h-4 w-4" /> New
        </button>
      </div>

      {visibleActiveStays.length === 0 && filteredBookings.length === 0 ? (
        <div className="pg-card border-dashed text-center text-xs text-slate-500">
          No records found under &ldquo;{filterStatus}&rdquo;.
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleActiveStays.map((st) => (
            <div key={st.id} className="pg-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-slate-900">
                      {st.tenant?.full_name || 'Resident'}
                    </p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        st.stay_type === 'DAILY'
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-teal-100 text-teal-800'
                      }`}
                    >
                      {st.stay_type}
                    </span>
                    {st.inGracePeriod && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        <Clock className="h-2.5 w-2.5" /> GRACE
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-slate-700">
                    {formatRoomAndBed(st.unit, st.bed)} • In {formatDateDisplay(st.check_in_date)}
                    {st.stay_type === 'DAILY' && st.expected_checkout_date
                      ? ` → Out ${formatDateDisplay(st.expected_checkout_date)}`
                      : ''}
                  </p>
                  {st.tenant?.phone && (
                    <a
                      href={`tel:${st.tenant.phone}`}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-teal-700"
                    >
                      <Phone className="h-3 w-3" /> {st.tenant.phone}
                    </a>
                  )}
                </div>
                <div className="text-right text-xs">
                  <p className="font-bold text-teal-800">
                    {st.stay_type === 'DAILY'
                      ? `${formatINR(st.daily_rate)}/d`
                      : `${formatINR(st.monthly_rent)}/mo`}
                  </p>
                  <p className="text-[11px] font-semibold text-emerald-700">ACTIVE</p>
                </div>
              </div>
            </div>
          ))}

          {filteredBookings.map((bk) => (
            <div key={bk.id} className="pg-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">
                    {bk.tenant?.full_name || 'Guest'}
                    <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px]">
                      {bk.booking_type}
                    </span>
                  </p>
                  <p className="text-xs font-medium text-slate-700">
                    {formatRoomAndBed(bk.unit, bk.bed)} • Check-in{' '}
                    {formatDateDisplay(bk.expected_checkin_date)}
                  </p>
                  {bk.tenant?.phone && (
                    <a
                      href={`tel:${bk.tenant.phone}`}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-teal-700"
                    >
                      <Phone className="h-3 w-3" /> {bk.tenant.phone}
                    </a>
                  )}
                </div>
                <div className="text-right text-xs">
                  <p className="font-bold text-indigo-700">
                    Token {formatINR(bk.advance_token_amount)}
                  </p>
                  <p className="text-slate-500">{bk.status}</p>
                </div>
              </div>

              {bk.status === 'RESERVED' && (
                <div className="mt-3 flex gap-2 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setConvertTarget(bk);
                    }}
                    className="pg-btn-primary flex-1 py-1.5 text-xs"
                  >
                    <CheckCircle className="h-4 w-4" /> Convert to Check-in
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      cancelAdvanceBooking({
                        role,
                        booking: bk,
                        hasActiveStay: Boolean(data.activeStayByBedId[bk.bed_id])
                      })
                    }
                    className="pg-btn-secondary border-rose-200 bg-rose-50 text-rose-700"
                  >
                    <XCircle className="h-4 w-4" /> Cancel
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <ModalSheet
        open={pickBedOpen}
        onClose={() => setPickBedOpen(false)}
        title="Select Room & Bed"
      >
        <div className="space-y-2">
          {activeBeds.map(({ unit, bed, bedStatus }) => (
            <button
              key={bed.id}
              type="button"
              onClick={() => {
                setPickBedOpen(false);
                setSelectedSlot({ unit, bed, bedStatus });
              }}
              className="tap-target flex w-full items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left text-xs hover:bg-slate-50"
            >
              <div>
                <p className="font-bold text-slate-900">{formatRoomAndBed(unit, bed)}</p>
                <p className="text-[11px] text-slate-500">
                  {bedStatus?.occupied
                    ? `Occupied (${bedStatus.activeStay.tenant_name})`
                    : 'Available'}
                </p>
              </div>
              <span className="rounded-lg bg-teal-50 px-2.5 py-1 font-bold text-teal-800">
                Select
              </span>
            </button>
          ))}
        </div>
      </ModalSheet>

      {selectedSlot && (
        <CheckInModal
          open
          onClose={() => setSelectedSlot(null)}
          mode="ADVANCE"
          unit={selectedSlot.unit}
          bed={selectedSlot.bed}
          bedStatus={selectedSlot.bedStatus}
          data={data}
          role={role}
        />
      )}

      {convertTarget && (
        <ModalSheet
          open
          onClose={() => setConvertTarget(null)}
          title="Convert Advance Booking"
          subtitle={`${convertTarget.tenant?.full_name} • ${formatRoomAndBed(
            convertTarget.unit,
            convertTarget.bed
          )}`}
        >
          <div className="space-y-3 text-xs">
            <p>
              Check-in date: <strong>{formatDateDisplay(todayISO())}</strong>
            </p>
            {Number(convertTarget.advance_token_amount) > 0 && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
                <p className="font-bold text-indigo-900">
                  Credit Token ({formatINR(convertTarget.advance_token_amount)}) toward:
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {['DEPOSIT', 'RENT'].map((target) => (
                    <button
                      key={target}
                      type="button"
                      onClick={() => setCreditTarget(target)}
                      className={`tap-target rounded-xl border font-bold ${
                        creditTarget === target
                          ? 'border-indigo-700 bg-indigo-700 text-white'
                          : 'border-indigo-200 bg-white text-indigo-900'
                      }`}
                    >
                      {target === 'DEPOSIT' ? 'Security Deposit' : 'First Rent Bill'}
                    </button>
                  ))}
                </div>
                {creditTarget === 'RENT' && Number(convertTarget.agreed_deposit || 0) > 0 && (
                  <p className="mt-2 font-semibold text-amber-800">
                    Deposit Pending: {formatINR(convertTarget.agreed_deposit)} will remain tracked
                    until paid.
                  </p>
                )}
              </div>
            )}
            {error && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                {error}
              </p>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={handleConvert}
              className="pg-btn-primary"
            >
              {busy ? 'Converting...' : 'Confirm Check-in Now'}
            </button>
          </div>
        </ModalSheet>
      )}
    </div>
  );
}