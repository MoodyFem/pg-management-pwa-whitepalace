import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarClock,
  Clock,
  Edit3,
  LogOut,
  Phone,
  Share2,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import { ModalSheet } from './ModalSheet.jsx';
import {
  addDaysISO,
  formatDateDisplay,
  formatINR,
  getCycleDayLabel,
  todayISO
} from '../domain/formatters.js';
import {
  checkoutDailyStay,
  convertDailyGuestToMonthly,
  extendDailyStay,
  setStayGracePeriodAdmin,
  updateTenantStayTerms,
  vacateMonthlyStay
} from '../services/stayActions.js';
import { approveAndRefundDeposit, softDeleteRecordAdmin } from '../services/ledgerActions.js';
import { buildInvoiceWhatsAppText, openWhatsAppShare } from '../domain/whatsapp.js';
import { previewCheckInMonthlyBill, previewMidCycleVacateBill } from '../domain/prorata.js';

/**
 * Occupied bed detail modal supporting Grace Period badge & Admin-only Grace editor,
 * per-tenant Rent/Cycle/Deposit/Pro-Rata editing, WhatsApp receipts, Daily extension/conversion,
 * and Admin-only Mark Vacant / Vacate.
 * @param {object} props
 */
export function BedDetailModal({ open, onClose, unit, bed, bedStatus, data, role }) {
  const stay = bedStatus?.activeStay || null;
  const tenant = stay ? data.tenantById[stay.tenant_id] : null;
  const isAdmin = role === 'ADMIN';
  const settings = data.settingsMap || {};
  const stayDivisorMode = stay?.prorata_divisor_mode || 'STANDARD_30';

  const [subView, setSubView] = useState('SUMMARY');
  const [extendDays, setExtendDays] = useState(1);
  const [conversionDate, setConversionDate] = useState(todayISO());
  const [cycleDay, setCycleDay] = useState(1);
  const [monthlyRent, setMonthlyRent] = useState(Number(unit?.rent_2_sharing || 10500));
  const [secDeposit, setSecDeposit] = useState(Number(settings.default_security_deposit || 10000));
  const [editDivisorMode, setEditDivisorMode] = useState(stayDivisorMode);
  const [graceUntilDate, setGraceUntilDate] = useState(stay?.grace_until_date || addDaysISO(todayISO(), 3));
  const [graceNotes, setGraceNotes] = useState(stay?.grace_notes || '');
  const [vacateDate, setVacateDate] = useState(todayISO());
  const [useVacateProrata, setUseVacateProrata] = useState(true);
  const [deductionAmt, setDeductionAmt] = useState(0);
  const [deductionReason, setDeductionReason] = useState('');
  const [refundNowAdmin, setRefundNowAdmin] = useState(false);
  const [refundMode, setRefundMode] = useState('UPI');
  const [refundRef, setRefundRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!stay) return;
    setSubView('SUMMARY');
    setMonthlyRent(Number(stay.monthly_rent || unit?.rent_2_sharing || 10500));
    setCycleDay(Number(stay.billing_cycle_day ?? 1));
    setSecDeposit(Number(stay.security_deposit_expected || 0));
    setEditDivisorMode(stay.prorata_divisor_mode || 'STANDARD_30');
    setGraceUntilDate(stay.grace_until_date || addDaysISO(todayISO(), 3));
    setGraceNotes(stay.grace_notes || '');
    setError('');
  }, [
    stay?.id,
    stay?.monthly_rent,
    stay?.billing_cycle_day,
    stay?.security_deposit_expected,
    stay?.prorata_divisor_mode,
    stay?.grace_until_date,
    stay?.grace_notes,
    unit?.rent_2_sharing
  ]);

  const stayInvoices = useMemo(
    () =>
      stay
        ? data.enrichedInvoices.filter((i) => i.stay_id === stay.id && i.status !== 'VOID')
        : [],
    [stay, data.enrichedInvoices]
  );

  const latestInvoice = stayInvoices[stayInvoices.length - 1] || null;

  const deposit = useMemo(
    () => (stay ? data.enrichedDeposits.find((d) => d.stay_id === stay.id) || null : null),
    [stay, data.enrichedDeposits]
  );

  const convertPreview = useMemo(() => {
    if (!stay) return null;
    try {
      return previewCheckInMonthlyBill({
        checkInDate: conversionDate,
        billingCycleDay: cycleDay,
        monthlyRent,
        divisorMode: editDivisorMode
      });
    } catch {
      return null;
    }
  }, [stay, conversionDate, cycleDay, monthlyRent, editDivisorMode]);

  const vacatePreview = useMemo(() => {
    if (!stay || !latestInvoice || stay.stay_type !== 'MONTHLY') return null;
    if (vacateDate < latestInvoice.period_start || vacateDate >= latestInvoice.period_end) {
      return null;
    }
    try {
      return previewMidCycleVacateBill({
        cycleStartDate: latestInvoice.period_start,
        vacateDate,
        monthlyRent: stay.monthly_rent,
        divisorMode: stayDivisorMode
      });
    } catch {
      return null;
    }
  }, [latestInvoice, stay, vacateDate, stayDivisorMode]);

  if (!unit || !bed || !stay) return null;

  const unitDefaultRent =
    unit.sharing_capacity === 1
      ? Number(unit.rent_1_sharing)
      : unit.sharing_capacity === 3
      ? Number(unit.rent_3_sharing)
      : unit.sharing_capacity === 4
      ? Number(unit.rent_4_sharing)
      : Number(unit.rent_2_sharing);

  const runAction = async (fn) => {
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={`${tenant?.full_name || stay.tenant_name} • ${unit.name}`}
      subtitle={`${bed.bed_label} • ${stay.stay_type === 'DAILY' ? 'Daily Stay' : 'Monthly Resident'}`}
    >
      <div className="space-y-3.5">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="flex items-center justify-between">
            <a
              href={`tel:${tenant?.phone}`}
              className="inline-flex items-center gap-1 font-bold text-teal-700"
            >
              <Phone className="h-3.5 w-3.5" /> {tenant?.phone}
            </a>
            <span className="rounded-full bg-white px-2.5 py-0.5 font-bold text-slate-800">
              {stay.stay_type === 'DAILY'
                ? `${formatINR(stay.daily_rate)}/day`
                : `${formatINR(stay.monthly_rent)}/mo`}
            </span>
          </div>
          <p className="mt-1.5 text-slate-600">
            In: <strong>{formatDateDisplay(stay.check_in_date)}</strong> •{' '}
            {stay.stay_type === 'DAILY'
              ? `Out: ${formatDateDisplay(stay.expected_checkout_date)} (${stay.number_of_days}d)`
              : `${getCycleDayLabel(stay.billing_cycle_day)} • ${
                  stayDivisorMode === 'ACTUAL_DAYS' ? 'Actual Days' : '30-Day Divisor'
                }`}
          </p>
          {stay.grace_until_date && (
            <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-amber-100 px-2.5 py-1.5 font-semibold text-amber-900">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>
                Grace Period until <strong>{formatDateDisplay(stay.grace_until_date)}</strong>
                {stay.grace_notes ? ` — ${stay.grace_notes}` : ''}
              </span>
            </div>
          )}
        </div>

        {subView === 'SUMMARY' && (
          <div className="space-y-3">
            {latestInvoice && (
              <div className="rounded-xl border border-slate-200 p-3 text-xs">
                <div className="flex justify-between font-bold">
                  <span>Latest Bill ({latestInvoice.computedStatus})</span>
                  <span className="text-rose-700">Due: {formatINR(latestInvoice.balance)}</span>
                </div>
                <p className="mt-1 text-slate-600">{latestInvoice.formula_breakdown}</p>
                <button
                  type="button"
                  onClick={() =>
                    openWhatsAppShare({
                      phone: tenant?.phone,
                      message: buildInvoiceWhatsAppText({
                        pgName: settings.pg_name,
                        tenantName: tenant?.full_name || stay.tenant_name,
                        roomLabel: unit.name,
                        bedLabel: bed.bed_label,
                        invoice: latestInvoice,
                        deposit
                      })
                    })
                  }
                  className="pg-btn-secondary mt-2.5 w-full border-emerald-200 bg-emerald-50 text-emerald-800"
                >
                  <Share2 className="h-3.5 w-3.5" /> Share WhatsApp Receipt
                </button>
              </div>
            )}

            {stay.stay_type === 'DAILY' ? (
              <div className="grid gap-2">
                <button
                  type="button"
                  onClick={() => setSubView('EXTEND')}
                  className="pg-btn-secondary border-sky-300 bg-sky-50 text-sky-900"
                >
                  <CalendarClock className="h-4 w-4" /> Extend Daily Stay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMonthlyRent(unitDefaultRent);
                    setSubView('CONVERT');
                  }}
                  className="pg-btn-secondary border-teal-300 bg-teal-50 text-teal-900"
                >
                  <ArrowRightLeft className="h-4 w-4" /> Convert to Monthly Tenant
                </button>
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSubView('GRACE')}
                      className="pg-btn-secondary border-amber-300 bg-amber-50 text-amber-900"
                    >
                      <Clock className="h-4 w-4" /> Admin: Set / Extend Grace Period
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          await checkoutDailyStay({ role, stay, bed });
                          onClose();
                        })
                      }
                      className="pg-btn-primary bg-slate-800"
                    >
                      <LogOut className="h-4 w-4" /> Admin: Mark Vacant / Check-out
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="grid gap-2">
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSubView('EDIT_STAY')}
                      className="pg-btn-secondary w-full border-teal-300 bg-teal-50 text-teal-900"
                    >
                      <Edit3 className="h-4 w-4" /> Edit This Tenant&apos;s Rent / Cycle / Deposit
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubView('GRACE')}
                      className="pg-btn-secondary w-full border-amber-300 bg-amber-50 text-amber-900"
                    >
                      <Clock className="h-4 w-4" /> Admin: Set / Extend Grace Period
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubView('VACATE')}
                      className="pg-btn-secondary w-full border-rose-300 bg-rose-50 text-rose-800"
                    >
                      <LogOut className="h-4 w-4" /> Admin: Mark Vacant / Vacate Resident
                    </button>
                  </>
                )}
              </div>
            )}

            {isAdmin && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    await softDeleteRecordAdmin({ role, table: 'stays', id: stay.id });
                    onClose();
                  })
                }
                className="pg-btn-secondary w-full border-rose-200 text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" /> Admin: Soft-Delete Stay
              </button>
            )}
          </div>
        )}

        {subView === 'GRACE' && isAdmin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await setStayGracePeriodAdmin({
                  role,
                  stay,
                  graceUntilDate,
                  graceNotes
                });
                setSubView('SUMMARY');
              });
            }}
            className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs"
          >
            <p className="font-bold text-amber-900">
              Admin: Grace Period (Bed remains Occupied)
            </p>
            <div>
              <label className="pg-label">Grace Until Date</label>
              <input
                type="date"
                value={graceUntilDate}
                min={todayISO()}
                onChange={(e) => setGraceUntilDate(e.target.value)}
                className="pg-input"
                required
              />
            </div>
            <div>
              <label className="pg-label">Notes (Optional)</label>
              <input
                type="text"
                value={graceNotes}
                onChange={(e) => setGraceNotes(e.target.value)}
                placeholder="e.g., Moving out Sunday evening"
                className="pg-input"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubView('SUMMARY')}
                className="pg-btn-secondary flex-1"
              >
                Back
              </button>
              {stay.grace_until_date && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      await setStayGracePeriodAdmin({
                        role,
                        stay,
                        graceUntilDate: null,
                        graceNotes: ''
                      });
                      setSubView('SUMMARY');
                    })
                  }
                  className="pg-btn-secondary border-rose-200 text-rose-700"
                >
                  Clear
                </button>
              )}
              <button type="submit" disabled={busy} className="pg-btn-primary flex-1 bg-amber-700">
                Save Grace
              </button>
            </div>
          </form>
        )}

        {subView === 'EDIT_STAY' && isAdmin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await updateTenantStayTerms({
                  role,
                  stay,
                  monthlyRent,
                  billingCycleDay: cycleDay,
                  prorataDivisorMode: editDivisorMode,
                  securityDepositExpected: secDeposit,
                  deposit
                });
                setSubView('SUMMARY');
              });
            }}
            className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-xs"
          >
            <p className="font-bold text-teal-900">
              Update Only {tenant?.full_name || stay.tenant_name} ({bed.bed_label})
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="pg-label">Monthly Rent (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={monthlyRent}
                  onChange={(e) => setMonthlyRent(e.target.value)}
                  className="pg-input font-bold"
                  required
                />
              </div>
              <div>
                <label className="pg-label">Security Deposit (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={secDeposit}
                  onChange={(e) => setSecDeposit(e.target.value)}
                  className="pg-input font-bold"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="pg-label">Billing Cycle Day</label>
                <select
                  value={cycleDay}
                  onChange={(e) => setCycleDay(Number(e.target.value))}
                  className="pg-input"
                >
                  <option value={1}>1st of month</option>
                  <option value={5}>5th of month</option>
                  <option value={10}>10th of month</option>
                  <option value={15}>15th of month</option>
                  <option value={20}>20th of month</option>
                  <option value={25}>25th of month</option>
                  <option value={0}>Check-in Anniversary</option>
                </select>
              </div>
              <div>
                <label className="pg-label">Pro-Rata Divisor</label>
                <select
                  value={editDivisorMode}
                  onChange={(e) => setEditDivisorMode(e.target.value)}
                  className="pg-input"
                >
                  <option value="STANDARD_30">30-Day Month</option>
                  <option value="ACTUAL_DAYS">Actual Month Days</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubView('SUMMARY')}
                className="pg-btn-secondary flex-1"
              >
                Cancel
              </button>
              <button type="submit" disabled={busy} className="pg-btn-primary flex-1">
                Save Terms
              </button>
            </div>
          </form>
        )}

        {subView === 'EXTEND' && (
          <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-xs">
            <p className="font-bold">
              Add Extra Days (Current out: {formatDateDisplay(stay.expected_checkout_date)})
            </p>
            <div className="flex gap-2">
              {[1, 2, 3, 5, 7].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setExtendDays(d)}
                  className={`tap-target flex-1 rounded-xl border font-bold ${
                    extendDays === d
                      ? 'border-sky-600 bg-sky-600 text-white'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  +{d}d
                </button>
              ))}
            </div>
            <p className="font-semibold text-sky-900">
              New Checkout: {formatDateDisplay(addDaysISO(stay.expected_checkout_date, extendDays))}{' '}
              (+{formatINR(extendDays * stay.daily_rate)})
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubView('SUMMARY')}
                className="pg-btn-secondary flex-1"
              >
                Back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    await extendDailyStay({
                      role,
                      stay,
                      dailyInvoice: latestInvoice,
                      newCheckoutDate: addDaysISO(stay.expected_checkout_date, extendDays),
                      reservedBookings: bedStatus.reservedBookings || []
                    });
                    setSubView('SUMMARY');
                  })
                }
                className="pg-btn-primary flex-1 bg-sky-700"
              >
                Confirm
              </button>
            </div>
          </div>
        )}

        {subView === 'CONVERT' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await convertDailyGuestToMonthly({
                  role,
                  dailyStay: stay,
                  unit,
                  bed,
                  conversionDate,
                  billingCycleDay: cycleDay,
                  monthlyRent,
                  securityDepositExpected: secDeposit,
                  divisorMode: editDivisorMode,
                  reservedBookings: bedStatus.reservedBookings || []
                });
                onClose();
              });
            }}
            className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="pg-label">Conversion Date</label>
                <input
                  type="date"
                  value={conversionDate}
                  onChange={(e) => setConversionDate(e.target.value)}
                  className="pg-input"
                  required
                />
              </div>
              <div>
                <label className="pg-label">Rent Cycle Day</label>
                <select
                  value={cycleDay}
                  onChange={(e) => setCycleDay(Number(e.target.value))}
                  className="pg-input"
                >
                  <option value={1}>1st of month</option>
                  <option value={15}>15th of month</option>
                  <option value={20}>20th of month</option>
                  <option value={0}>Anniversary</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={monthlyRent}
                onChange={(e) => setMonthlyRent(e.target.value)}
                disabled={!isAdmin}
                className="pg-input font-bold"
              />
              <input
                type="number"
                value={secDeposit}
                onChange={(e) => setSecDeposit(e.target.value)}
                placeholder="Security Deposit"
                className="pg-input font-bold"
              />
            </div>
            {convertPreview && (
              <p className="rounded-lg bg-white p-2 font-medium text-teal-900">
                {convertPreview.formulaBreakdown}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubView('SUMMARY')}
                className="pg-btn-secondary flex-1"
              >
                Back
              </button>
              <button type="submit" disabled={busy} className="pg-btn-primary flex-1">
                Convert
              </button>
            </div>
          </form>
        )}

        {subView === 'VACATE' && isAdmin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await vacateMonthlyStay({
                  role,
                  stay,
                  vacateDate,
                  latestInvoice,
                  deposit,
                  divisorMode: stayDivisorMode,
                  deductionAmount: deductionAmt,
                  deductionReason,
                  createMidCycleProrata: Boolean(useVacateProrata && vacatePreview)
                });
                if (refundNowAdmin && deposit) {
                  await approveAndRefundDeposit({
                    role,
                    deposit,
                    deductionAmount: deductionAmt,
                    deductionReason,
                    refundedAmount: Math.max(
                      0,
                      Number(deposit.paid_amount || 0) - Number(deductionAmt || 0)
                    ),
                    refundMode,
                    refundReference: refundRef,
                    refundDate: vacateDate
                  });
                }
                onClose();
              });
            }}
            className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs"
          >
            <div>
              <label className="pg-label">Vacate Date</label>
              <input
                type="date"
                value={vacateDate}
                onChange={(e) => setVacateDate(e.target.value)}
                className="pg-input"
                required
              />
            </div>
            {vacatePreview && (
              <div className="rounded-lg bg-white p-2.5">
                <label className="flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={useVacateProrata}
                    onChange={(e) => setUseVacateProrata(e.target.checked)}
                  />
                  Mid-Cycle Pro-Rata Adjustment
                </label>
                {useVacateProrata && (
                  <p className="mt-1 text-teal-800">{vacatePreview.formulaBreakdown}</p>
                )}
              </div>
            )}
            {deposit && (
              <div className="space-y-2 rounded-lg bg-white p-2.5">
                <p className="font-bold">Deposit Held: {formatINR(deposit.paid_amount)}</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={deductionAmt}
                    onChange={(e) => setDeductionAmt(e.target.value)}
                    placeholder="Deduction ₹"
                    className="pg-input"
                  />
                  <input
                    type="text"
                    value={deductionReason}
                    onChange={(e) => setDeductionReason(e.target.value)}
                    placeholder="Reason"
                    className="pg-input"
                  />
                </div>
                <label className="flex items-center gap-2 font-bold text-teal-800">
                  <input
                    type="checkbox"
                    checked={refundNowAdmin}
                    onChange={(e) => setRefundNowAdmin(e.target.checked)}
                  />
                  <ShieldCheck className="h-3.5 w-3.5" /> Admin: Refund Now
                </label>
                {refundNowAdmin && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={refundMode}
                      onChange={(e) => setRefundMode(e.target.value)}
                      className="pg-input"
                    >
                      <option value="UPI">UPI</option>
                      <option value="CASH">Cash</option>
                      <option value="BANK_TRANSFER">Bank</option>
                    </select>
                    <input
                      type="text"
                      value={refundRef}
                      onChange={(e) => setRefundRef(e.target.value)}
                      placeholder="UTR #"
                      className="pg-input"
                    />
                  </div>
                )}
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubView('SUMMARY')}
                className="pg-btn-secondary flex-1"
              >
                Back
              </button>
              <button type="submit" disabled={busy} className="pg-btn-primary flex-1 bg-rose-700">
                Confirm Vacate
              </button>
            </div>
          </form>
        )}

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </p>
        )}
      </div>
    </ModalSheet>
  );
}