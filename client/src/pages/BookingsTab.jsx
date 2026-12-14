import React, { useMemo, useState } from 'react';
import { CalendarPlus, CheckCircle, Phone, XCircle } from 'lucide-react';
import { formatDateDisplay, formatINR, todayISO } from '../domain/formatters.js';
import { allocateDailyStay, allocateMonthlyTenant } from '../services/stayActions.js';
import { cancelAdvanceBooking } from '../services/ledgerActions.js';
import { CheckInModal } from '../components/CheckInModal.jsx';
import { ModalSheet } from '../components/ModalSheet.jsx';

/**
 * Advance Booking & Check-in queue management with bed picker, token crediting,
 * one-tap Convert to Check-in, and booking cancellation.
 * @param {object} props
 * @param {object} props.data
 * @param {'ADMIN'|'STAFF'} props.role
 */
export function BookingsTab({ data, role }) {
  const [filterStatus, setFilterStatus] = useState('RESERVED');
  const [pickBedOpen, setPickBedOpen] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [convertTarget, setConvertTarget] = useState(null);
  const [creditTarget, setCreditTarget] = useState('DEPOSIT');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const bookings = useMemo(() => {
    return data.bookings
      .filter((b) => (filterStatus === 'ALL' ? true : b.status === filterStatus))
      .map((b) => ({
        ...b,
        tenant: data.tenantById[b.tenant_id],
        unit: data.unitById[b.unit_id],
        bed: data.bedById[b.bed_id]
      }));
  }, [data.bookings, data.tenantById, data.unitById, data.bedById, filterStatus]);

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
      const bs = data.bedStatusById[bk.bed.id];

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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {['RESERVED', 'CONVERTED', 'CANCELLED', 'ALL'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`tap-target rounded-lg px-2.5 text-xs font-bold ${
                filterStatus === st ? 'bg-teal-700 text-white' : 'text-slate-600'
              }`}
            >
              {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setPickBedOpen(true)}
          className="pg-btn-primary w-auto px-3.5 text-xs"
        >
          <CalendarPlus className="h-4 w-4" /> New
        </button>
      </div>

      {bookings.length === 0 ? (
        <div className="pg-card border-dashed text-center text-xs text-slate-500">
          No bookings found under &ldquo;{filterStatus}&rdquo;.
        </div>
      ) : (
        <div className="space-y-2.5">
          {bookings.map((bk) => (
            <div key={bk.id} className="pg-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">
                    {bk.tenant?.full_name || 'Guest'}
                    <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px]">
                      {bk.booking_type}
                    </span>
                  </p>
                  <p className="text-xs text-slate-600">
                    {bk.unit?.name} • {bk.bed?.bed_label} • Check-in{' '}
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
                    onClick={() => cancelAdvanceBooking({ role, booking: bk })}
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
                <p className="font-bold text-slate-900">
                  {unit.name} • {bed.bed_label}
                </p>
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
          mode={selectedSlot.bedStatus?.occupied ? 'ADVANCE' : 'MONTHLY'}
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
          subtitle={`${convertTarget.tenant?.full_name} • ${convertTarget.unit?.name}`}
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