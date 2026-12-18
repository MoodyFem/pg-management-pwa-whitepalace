import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calculator, CheckCircle2, Share2, Tag } from 'lucide-react';
import { ModalSheet } from './ModalSheet.jsx';
import { DocumentCaptureInput } from './DocumentCaptureInput.jsx';
import { allocateDailyStay, allocateMonthlyTenant } from '../services/stayActions.js';
import { createAdvanceBooking } from '../services/ledgerActions.js';
import {
  addDaysISO,
  diffDaysExclusive,
  formatDateDisplay,
  formatINR,
  todayISO
} from '../domain/formatters.js';
import { previewCheckInMonthlyBill } from '../domain/prorata.js';
import { computePromoDiscount, validatePromoForInvoice } from '../domain/billing.js';
import {
  validateAdvanceBooking,
  validateDailyStayAllocation
} from '../domain/availability.js';
import {
  validateGovId,
  validateIndianPhone,
  validateUpiUtr
} from '../domain/validators.js';

const CYCLE_OPTIONS = [
  { value: 1, label: '1st of month' },
  { value: 5, label: '5th of month' },
  { value: 10, label: '10th of month' },
  { value: 15, label: '15th of month' },
  { value: 20, label: '20th of month' },
  { value: 25, label: '25th of month' },
  { value: 0, label: 'Check-in Anniversary' }
];

const ID_TYPE_OPTIONS = [
  { value: 'AADHAAR_VID', label: 'Aadhaar / VID' },
  { value: 'PAN', label: 'PAN Card' },
  { value: 'DRIVING_LICENSE', label: 'Driving License' },
  { value: 'PASSPORT', label: 'Passport' }
];

/**
 * Bed allocation modal supporting Monthly Check-in (per-stay Pro-Rata divisor),
 * Daily Short-Stay, Advance Booking, direct-camera 4-slot KYC capture,
 * Indian phone/ID/UTR validation, and explicit WhatsApp receipt confirmation.
 * @param {object} props
 */
export function CheckInModal({ open, onClose, mode, unit, bed, bedStatus, data, role }) {
  const settings = data.settingsMap || {};
  const isAdmin = role === 'ADMIN';
  const defaultDivisorMode = settings.prorata_divisor_mode || 'STANDARD_30';
  const dailyMin = Number(settings.daily_rate_min || 300);
  const dailyMax = Number(settings.daily_rate_max || 500);
  const dailyDefault = Number(settings.daily_rate_default || 400);
  const defaultSecDeposit = Number(settings.default_security_deposit || 10000);

  const unitDefaultRent = useMemo(() => {
    if (!unit) return 10500;
    const cap = Number(unit.sharing_capacity || 2);
    if (cap === 1) return Number(unit.rent_1_sharing);
    if (cap === 3) return Number(unit.rent_3_sharing);
    if (cap === 4) return Number(unit.rent_4_sharing);
    return Number(unit.rent_2_sharing);
  }, [unit]);

  const [tabMode, setTabMode] = useState(mode || 'MONTHLY');
  const [bookingType, setBookingType] = useState('MONTHLY');
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [idType, setIdType] = useState('AADHAAR_VID');
  const [idNumber, setIdNumber] = useState('');

  const [photoData, setPhotoData] = useState('');
  const [idFrontData, setIdFrontData] = useState('');
  const [idBackData, setIdBackData] = useState('');
  const [regFormData, setRegFormData] = useState('');

  const [checkInDate, setCheckInDate] = useState(todayISO());
  const [checkOutDate, setCheckOutDate] = useState(addDaysISO(todayISO(), 1));
  const [billingCycleDay, setBillingCycleDay] = useState(1);
  const [divisorMode, setDivisorMode] = useState(defaultDivisorMode);
  const [monthlyRent, setMonthlyRent] = useState(unitDefaultRent);
  const [dailyRate, setDailyRate] = useState(dailyDefault);
  const [secDeposit, setSecDeposit] = useState(defaultSecDeposit);
  const [keyDeposit, setKeyDeposit] = useState(0);
  const [rentPaidNow, setRentPaidNow] = useState(0);
  const [depositPaidNow, setDepositPaidNow] = useState(0);
  const [advanceToken, setAdvanceToken] = useState(1000);
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [screenshotData, setScreenshotData] = useState('');

  const [selectedPromoId, setSelectedPromoId] = useState('');
  const [manualProRata, setManualProRata] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTabMode(mode || 'MONTHLY');
    setMonthlyRent(unitDefaultRent);
    setDailyRate(dailyDefault);
    setSecDeposit(defaultSecDeposit);
    setKeyDeposit(0);
    setCheckInDate(todayISO());
    setCheckOutDate(addDaysISO(todayISO(), 1));
    setBillingCycleDay(1);
    setDivisorMode(defaultDivisorMode);
    setSelectedTenantId('');
    setFullName('');
    setPhone('');
    setEmergencyContact('');
    setIdType('AADHAAR_VID');
    setIdNumber('');
    setPhotoData('');
    setIdFrontData('');
    setIdBackData('');
    setRegFormData('');
    setRentPaidNow(0);
    setDepositPaidNow(0);
    setAdvanceToken(1000);
    setTransactionRef('');
    setScreenshotData('');
    setSelectedPromoId('');
    setManualProRata('');
    setOverrideReason('');
    setConfirmation(null);
    setError('');
  }, [open, mode, unitDefaultRent, dailyDefault, defaultSecDeposit, defaultDivisorMode]);

  const isFutureCheckIn = checkInDate > todayISO();

  const monthlyPreview = useMemo(() => {
    try {
      return previewCheckInMonthlyBill({ checkInDate, billingCycleDay, monthlyRent, divisorMode });
    } catch {
      return null;
    }
  }, [checkInDate, billingCycleDay, monthlyRent, divisorMode]);

  const selectedPromo = isAdmin ? data.promos.find((p) => p.id === selectedPromoId) || null : null;
  const promoDiscount = useMemo(() => {
    if (!selectedPromo || !monthlyPreview) return 0;
    const base = isAdmin && manualProRata !== '' ? Number(manualProRata) : monthlyPreview.amount;
    const valid = validatePromoForInvoice({
      promo: selectedPromo,
      invoiceType: monthlyPreview.invoiceType,
      today: checkInDate
    });
    return valid.valid ? computePromoDiscount(base, selectedPromo) : 0;
  }, [selectedPromo, monthlyPreview, isAdmin, manualProRata, checkInDate]);

  const dailyDays = Math.max(0, diffDaysExclusive(checkInDate, checkOutDate));
  const dailyTotal = Math.round(dailyDays * Number(dailyRate || 0));

  const dailyValidation =
    tabMode === 'DAILY' && !isFutureCheckIn
      ? validateDailyStayAllocation({
          checkInDate,
          checkOutDate,
          activeStay: bedStatus?.activeStay,
          reservedBookings: bedStatus?.reservedBookings || []
        })
      : { allowed: true };

  const effectiveAdvanceType = tabMode === 'ADVANCE' ? bookingType : tabMode;
  const advanceValidation =
    tabMode === 'ADVANCE' || isFutureCheckIn
      ? validateAdvanceBooking({
          bookingType: effectiveAdvanceType,
          expectedCheckIn: checkInDate,
          expectedCheckOut: effectiveAdvanceType === 'DAILY' ? checkOutDate : null,
          activeStay: bedStatus?.activeStay,
          reservedBookings: bedStatus?.reservedBookings || []
        })
      : { allowed: true };

  if (!unit || !bed) return null;

  const isMonthlyForm = tabMode === 'MONTHLY' || (tabMode === 'ADVANCE' && bookingType === 'MONTHLY');
  const isDailyForm = tabMode === 'DAILY' || (tabMode === 'ADVANCE' && bookingType === 'DAILY');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const phoneCheck = validateIndianPhone(phone);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error);
      return;
    }

    let normalizedEmergency = '';
    if (emergencyContact.trim()) {
      const emergCheck = validateIndianPhone(emergencyContact);
      if (!emergCheck.valid) {
        setError(`Emergency Contact: ${emergCheck.error}`);
        return;
      }
      normalizedEmergency = emergCheck.normalized;
    }

    let normalizedId = '';
    if (idNumber.trim()) {
      const idCheck = validateGovId(idType, idNumber);
      if (!idCheck.valid) {
        setError(idCheck.error);
        return;
      }
      normalizedId = idCheck.normalized;
    }

    const totalPaidNow =
      tabMode === 'ADVANCE'
        ? Number(advanceToken || 0)
        : Number(rentPaidNow || 0) + Number(depositPaidNow || 0);

    let normalizedUtr = transactionRef.trim();
    if (paymentMode === 'UPI' && normalizedUtr) {
      const utrCheck = validateUpiUtr(normalizedUtr);
      if (!utrCheck.valid) {
        setError(utrCheck.error);
        return;
      }
      normalizedUtr = utrCheck.normalized;
    }

    setBusy(true);
    try {
      const tenantData = {
        full_name: fullName.trim(),
        phone: phoneCheck.normalized,
        emergency_contact: normalizedEmergency,
        id_type: idType,
        id_number: normalizedId,
        id_proof_type: idType,
        id_proof_number: normalizedId,
        photo_data: photoData,
        id_front_data: idFrontData,
        id_back_data: idBackData,
        reg_form_data: regFormData
      };

      if (tabMode === 'MONTHLY' && !isFutureCheckIn) {
        const res = await allocateMonthlyTenant({
          role,
          unit,
          bed,
          tenantId: selectedTenantId || null,
          tenantData,
          checkInDate,
          billingCycleDay: Number(billingCycleDay),
          monthlyRent: Number(monthlyRent),
          securityDepositExpected: Number(secDeposit || 0),
          securityDepositPaidNow: Number(depositPaidNow || 0),
          rentPaidNow: Number(rentPaidNow || 0),
          paymentMode,
          transactionRef: normalizedUtr,
          screenshotData,
          divisorMode,
          promo: selectedPromo,
          overriddenProRataAmount: isAdmin && manualProRata !== '' ? Number(manualProRata) : null,
          overrideReason: overrideReason.trim(),
          pgName: settings.pg_name || 'White Palace Executive Ladies PG',
          activeStay: bedStatus?.activeStay,
          reservedBookings: bedStatus?.reservedBookings || []
        });
        setConfirmation({
          title: 'Monthly Check-in Confirmed',
          depositBalance: res.depositBalance,
          whatsappUrl: res.whatsappUrl
        });
      } else if (tabMode === 'DAILY' && !isFutureCheckIn) {
        const res = await allocateDailyStay({
          role,
          unit,
          bed,
          tenantId: selectedTenantId || null,
          tenantData,
          checkInDate,
          expectedCheckoutDate: checkOutDate,
          dailyRate: Number(dailyRate),
          dailyRateMin: dailyMin,
          dailyRateMax: dailyMax,
          keyDepositExpected: Number(keyDeposit || 0),
          keyDepositPaidNow: Number(depositPaidNow || 0),
          rentPaidNow: Number(rentPaidNow || 0),
          paymentMode,
          transactionRef: normalizedUtr,
          screenshotData,
          pgName: settings.pg_name || 'White Palace Executive Ladies PG',
          activeStay: bedStatus?.activeStay,
          reservedBookings: bedStatus?.reservedBookings || []
        });
        setConfirmation({
          title: 'Daily Stay Confirmed',
          depositBalance: res.depositBalance,
          whatsappUrl: res.whatsappUrl
        });
      } else {
        const tokenAmount =
          tabMode === 'ADVANCE'
            ? Number(advanceToken || 0)
            : Number(rentPaidNow || 0) + Number(depositPaidNow || 0);

        await createAdvanceBooking({
          role,
          unit,
          bed,
          tenantId: selectedTenantId || null,
          tenantData,
          bookingType: effectiveAdvanceType,
          expectedCheckinDate: checkInDate,
          expectedCheckoutDate: effectiveAdvanceType === 'DAILY' ? checkOutDate : null,
          agreedMonthlyRent: Number(monthlyRent),
          agreedDailyRate: Number(dailyRate),
          agreedDeposit: effectiveAdvanceType === 'MONTHLY' ? Number(secDeposit) : Number(keyDeposit),
          advanceTokenAmount: tokenAmount,
          advancePaymentMode: paymentMode,
          advanceReference: normalizedUtr,
          screenshotData,
          billingCycleDay: Number(billingCycleDay),
          activeStay: bedStatus?.activeStay,
          reservedBookings: bedStatus?.reservedBookings || [],
          dailyRateMin: dailyMin,
          dailyRateMax: dailyMax
        });
        onClose();
      }
    } catch (err) {
      setError(err.message || 'Allocation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={`${unit.name} • ${bed.bed_label}`}
      subtitle={`${unit.sharing_capacity}-Sharing • Base ${formatINR(unitDefaultRent)}/mo`}
    >
      {confirmation ? (
        <div className="space-y-4 py-2 text-center text-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">{confirmation.title}</h3>
            <p className="mt-1 text-slate-600">
              {fullName} allocated to {unit.name} ({bed.bed_label}).
            </p>
          </div>
          {confirmation.depositBalance > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 font-bold text-amber-900">
              Deposit Pending: {formatINR(confirmation.depositBalance)}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <a
              href={confirmation.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="pg-btn-primary bg-emerald-700"
            >
              <Share2 className="h-4 w-4" /> Send WhatsApp Receipt
            </a>
            <button type="button" onClick={onClose} className="pg-btn-secondary w-full">
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
            {[
              { id: 'MONTHLY', label: 'Monthly', disabled: !bedStatus?.canBookMonthlyNow },
              { id: 'DAILY', label: 'Daily Stay', disabled: !bedStatus?.canBookDailyNow },
              { id: 'ADVANCE', label: 'Advance', disabled: false }
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={m.disabled}
                onClick={() => {
                  setTabMode(m.id);
                  setError('');
                }}
                className={`tap-target rounded-lg text-xs font-bold ${
                  tabMode === m.id
                    ? 'bg-white text-teal-800 shadow-sm'
                    : 'text-slate-600 disabled:opacity-40'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {isFutureCheckIn && tabMode !== 'ADVANCE' && (
            <div className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-2.5 text-xs text-indigo-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Future check-in date selected — this will be saved under{' '}
                <strong>Bookings → Reserved</strong> until arrival.
              </span>
            </div>
          )}

          {bedStatus?.maxDailyCheckoutDate && tabMode === 'DAILY' && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Advance booking arrives{' '}
                <strong>{formatDateDisplay(bedStatus.maxDailyCheckoutDate)}</strong>. Max daily
                checkout is that date.
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {data.tenants.length > 0 && (
              <select
                value={selectedTenantId}
                onChange={(e) => {
                  const tid = e.target.value;
                  setSelectedTenantId(tid);
                  const t = data.tenantById[tid];
                  if (t) {
                    setFullName(t.full_name || '');
                    setPhone(t.phone || '');
                    setEmergencyContact(t.emergency_contact || '');
                    setIdType(t.id_type || t.id_proof_type || 'AADHAAR_VID');
                    setIdNumber(t.id_number || t.id_proof_number || '');
                    setPhotoData(t.photo_data || '');
                    setIdFrontData(t.id_front_data || '');
                    setIdBackData(t.id_back_data || '');
                    setRegFormData(t.reg_form_data || '');
                  }
                }}
                className="pg-input"
              >
                <option value="">+ New Resident / Guest</option>
                {data.tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name} ({t.phone})
                  </option>
                ))}
              </select>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="pg-label">Full Name *</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="pg-input"
                  required
                />
              </div>
              <div>
                <label className="pg-label">Mobile (10-digit) *</label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="9876543210"
                  className="pg-input"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="pg-label">ID Type</label>
                <select
                  value={idType}
                  onChange={(e) => setIdType(e.target.value)}
                  className="pg-input"
                >
                  {ID_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="pg-label">ID Number</label>
                <input
                  type="text"
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                  placeholder="12-digit / ID"
                  className="pg-input"
                />
              </div>
              <div>
                <label className="pg-label">Emergency #</label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder="Parent/Guard."
                  className="pg-input"
                />
              </div>
            </div>

            {/* 4-Slot Direct Camera KYC Document Capture */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <p className="text-xs font-bold text-slate-800">
                KYC &amp; Registration Photos (Optional)
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <DocumentCaptureInput
                  label="1. Tenant Photo"
                  value={photoData}
                  onChange={setPhotoData}
                  captureMode="user"
                />
                <DocumentCaptureInput
                  label="2. ID Proof (Front)"
                  value={idFrontData}
                  onChange={setIdFrontData}
                  captureMode="environment"
                />
                <DocumentCaptureInput
                  label="3. ID Proof (Back — Address)"
                  value={idBackData}
                  onChange={setIdBackData}
                  captureMode="environment"
                />
                <DocumentCaptureInput
                  label="4. Signed PG Reg. Form"
                  value={regFormData}
                  onChange={setRegFormData}
                  captureMode="environment"
                />
              </div>
            </div>

            {tabMode === 'ADVANCE' && (
              <div className="grid grid-cols-2 gap-2">
                {['MONTHLY', 'DAILY'].map((bt) => (
                  <button
                    key={bt}
                    type="button"
                    onClick={() => setBookingType(bt)}
                    className={`tap-target rounded-xl border text-xs font-bold ${
                      bookingType === bt
                        ? 'border-teal-600 bg-teal-50 text-teal-800'
                        : 'border-slate-300 bg-white text-slate-600'
                    }`}
                  >
                    {bt === 'MONTHLY' ? 'Monthly Advance' : 'Daily Advance'}
                  </button>
                ))}
              </div>
            )}

            {isMonthlyForm && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="pg-label">
                      {tabMode === 'ADVANCE' ? 'Arrival Date' : 'Check-in Date'}
                    </label>
                    <input
                      type="date"
                      value={checkInDate}
                      onChange={(e) => setCheckInDate(e.target.value)}
                      className="pg-input"
                      required
                    />
                  </div>
                  <div>
                    <label className="pg-label">Cycle Due Day</label>
                    <select
                      value={billingCycleDay}
                      onChange={(e) => setBillingCycleDay(Number(e.target.value))}
                      className="pg-input"
                    >
                      {CYCLE_OPTIONS.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="pg-label">Monthly Rent (₹)</label>
                    <input
                      type="number"
                      value={monthlyRent}
                      onChange={(e) => setMonthlyRent(e.target.value)}
                      disabled={!isAdmin}
                      className="pg-input font-bold disabled:bg-slate-100"
                      required
                    />
                  </div>
                  <div>
                    <label className="pg-label">Security Deposit (₹)</label>
                    <input
                      type="number"
                      value={secDeposit}
                      onChange={(e) => setSecDeposit(e.target.value)}
                      className="pg-input font-bold"
                    />
                  </div>
                </div>
                <div>
                  <label className="pg-label">This Tenant&apos;s Pro-Rata Divisor</label>
                  <select
                    value={divisorMode}
                    onChange={(e) => setDivisorMode(e.target.value)}
                    className="pg-input"
                  >
                    <option value="STANDARD_30">Standard 30-Day Month (Rent ÷ 30)</option>
                    <option value="ACTUAL_DAYS">Actual Days in Month (28/29/30/31)</option>
                  </select>
                </div>
                {monthlyPreview && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50 p-2.5 text-xs text-teal-900">
                    <p className="flex items-center gap-1 font-bold">
                      <Calculator className="h-3.5 w-3.5" /> {monthlyPreview.formulaBreakdown}
                    </p>
                    <p className="mt-0.5 text-[11px] text-teal-700">
                      Next cycle: {formatDateDisplay(monthlyPreview.nextCycleStart)}
                    </p>
                  </div>
                )}
                {isAdmin && tabMode === 'MONTHLY' && !isFutureCheckIn && (
                  <div className="space-y-2 border-t border-slate-200 pt-2">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        value={manualProRata}
                        onChange={(e) => setManualProRata(e.target.value)}
                        placeholder="Admin Override ₹"
                        className="pg-input"
                      />
                      <input
                        type="text"
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="Override note"
                        className="pg-input"
                      />
                    </div>
                    <select
                      value={selectedPromoId}
                      onChange={(e) => setSelectedPromoId(e.target.value)}
                      className="pg-input"
                    >
                      <option value="">Admin: Apply Promo Code (Optional)</option>
                      {data.promos
                        .filter((p) => Number(p.is_active) === 1)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} — {p.title}
                          </option>
                        ))}
                    </select>
                    {promoDiscount > 0 && (
                      <p className="flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <Tag className="h-3.5 w-3.5" /> Discount: -{formatINR(promoDiscount)}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {isDailyForm && (
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="pg-label">Check-in</label>
                    <input
                      type="date"
                      value={checkInDate}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCheckInDate(v);
                        if (checkOutDate <= v) setCheckOutDate(addDaysISO(v, 1));
                      }}
                      className="pg-input"
                      required
                    />
                  </div>
                  <div>
                    <label className="pg-label">Check-out</label>
                    <input
                      type="date"
                      value={checkOutDate}
                      min={addDaysISO(checkInDate, 1)}
                      max={
                        tabMode === 'DAILY' && !isFutureCheckIn && bedStatus?.maxDailyCheckoutDate
                          ? bedStatus.maxDailyCheckoutDate
                          : undefined
                      }
                      onChange={(e) => setCheckOutDate(e.target.value)}
                      className="pg-input"
                      required
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs font-semibold">
                    <span>
                      Daily Rate ({isAdmin ? 'Admin Custom' : `₹${dailyMin}–₹${dailyMax}`})
                    </span>
                    <span className="font-bold text-teal-800">{formatINR(dailyRate)}/day</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={dailyMin}
                      max={dailyMax}
                      step="50"
                      value={Math.min(dailyMax, Math.max(dailyMin, Number(dailyRate || dailyDefault)))}
                      onChange={(e) => setDailyRate(Number(e.target.value))}
                      className="w-full accent-teal-700"
                    />
                    <input
                      type="number"
                      min={isAdmin ? 0 : dailyMin}
                      max={isAdmin ? 10000 : dailyMax}
                      value={dailyRate}
                      onChange={(e) => setDailyRate(e.target.value)}
                      className="pg-input w-24 font-bold"
                    />
                  </div>
                </div>
                <input
                  type="number"
                  value={keyDeposit}
                  onChange={(e) => setKeyDeposit(e.target.value)}
                  placeholder="Key/Linen Deposit ₹ (optional)"
                  className="pg-input"
                />
                <p className="rounded-lg bg-sky-50 px-2.5 py-2 text-xs font-bold text-sky-900">
                  {dailyDays} day(s) × {formatINR(dailyRate)} = {formatINR(dailyTotal)}
                </p>
                {!dailyValidation.allowed && (
                  <p className="text-xs font-semibold text-rose-700">{dailyValidation.reason}</p>
                )}
              </div>
            )}

            {(tabMode === 'ADVANCE' || isFutureCheckIn) && !advanceValidation.allowed && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {advanceValidation.reason}
              </p>
            )}

            <div className="space-y-2 rounded-xl border border-slate-200 p-3">
              {tabMode === 'ADVANCE' ? (
                <div>
                  <label className="pg-label">Advance Token (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={advanceToken}
                    onChange={(e) => setAdvanceToken(e.target.value)}
                    className="pg-input font-bold"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="pg-label">Rent Paid Now (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={rentPaidNow}
                      onChange={(e) => setRentPaidNow(e.target.value)}
                      className="pg-input font-bold"
                    />
                  </div>
                  <div>
                    <label className="pg-label">Deposit Paid Now (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={depositPaidNow}
                      onChange={(e) => setDepositPaidNow(e.target.value)}
                      className="pg-input font-bold"
                    />
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="pg-input"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
                <input
                  type="text"
                  inputMode={paymentMode === 'UPI' ? 'numeric' : 'text'}
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder={paymentMode === 'UPI' ? '12-digit UTR #' : 'Txn Ref #'}
                  className="pg-input"
                />
              </div>
              {paymentMode === 'UPI' && (
                <DocumentCaptureInput
                  label="UPI Screenshot (Optional)"
                  value={screenshotData}
                  onChange={setScreenshotData}
                  captureMode="environment"
                />
              )}
            </div>

            {error && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || !dailyValidation.allowed || !advanceValidation.allowed}
              className="pg-btn-primary"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {busy
                  ? 'Saving...'
                  : tabMode === 'ADVANCE' || isFutureCheckIn
                  ? 'Reserve Advance Booking'
                  : tabMode === 'MONTHLY'
                  ? 'Confirm Monthly Check-in'
                  : 'Confirm Daily Stay'}
              </span>
            </button>
          </form>
        </div>
      )}
    </ModalSheet>
  );
}