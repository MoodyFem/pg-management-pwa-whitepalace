import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarClock,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  FileCheck,
  LogOut,
  Phone,
  Share2,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import { ModalSheet } from './ModalSheet.jsx';
import { DocumentCaptureInput } from './DocumentCaptureInput.jsx';
import {
  addDaysISO,
  formatDateDisplay,
  formatINR,
  getCycleDayLabel,
  todayISO
} from '../domain/formatters.js';
import { validateIndianPhone } from '../domain/validators.js';
import {
  checkoutDailyStay,
  convertDailyGuestToMonthly,
  createOrUpdateTenant,
  extendDailyStay,
  setStayGracePeriodAdmin,
  softDeleteStayCascadeAdmin,
  updateTenantStayTerms,
  vacateMonthlyStay
} from '../services/stayActions.js';
import { updateRoomCapacityAndSharing } from '../services/roomActions.js';
import { approveAndRefundDeposit } from '../services/ledgerActions.js';
import { buildInvoiceWhatsAppText, openWhatsAppShare } from '../domain/whatsapp.js';
import { previewCheckInMonthlyBill, previewMidCycleVacateBill } from '../domain/prorata.js';

function maskGovId(idVal) {
  const s = String(idVal || '').trim();
  if (!s) return 'Not provided';
  if (s.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.max(4, s.length - 4))}-${s.slice(-4)}`;
}

/**
 * Occupied bed detail modal supporting Resident Name/Phone/Emergency editing,
 * masked KYC IDs with Admin Reveal toggle, 4-slot Camera KYC capture,
 * One-Tap Police Verification Packet, Grace Period, Vacated/Evicted exit logging,
 * cascade soft-delete, and one-tap room sharing restore when vacating the last occupant.
 * @param {object} props
 */
export function BedDetailModal({ open, onClose, unit, bed, bedStatus, data, role }) {
  const stay = bedStatus?.activeStay || null;
  const tenant = stay ? data.tenantById[stay.tenant_id] : null;
  const isAdmin = role === 'ADMIN';
  const settings = data.settingsMap || {};
  const stayDivisorMode = stay?.prorata_divisor_mode || 'STANDARD_30';

  const [subView, setSubView] = useState('SUMMARY');
  const [revealId, setRevealId] = useState(false);
  const [editName, setEditName] = useState(tenant?.full_name || '');
  const [editPhone, setEditPhone] = useState(tenant?.phone || '');
  const [editEmergency, setEditEmergency] = useState(tenant?.emergency_contact || '');
  const [extendDays, setExtendDays] = useState(1);
  const [conversionDate, setConversionDate] = useState(todayISO());
  const [cycleDay, setCycleDay] = useState(1);
  const [monthlyRent, setMonthlyRent] = useState(Number(unit?.rent_2_sharing || 10500));
  const [secDeposit, setSecDeposit] = useState(Number(settings.default_security_deposit || 10000));
  const [editDivisorMode, setEditDivisorMode] = useState(stayDivisorMode);
  const [graceUntilDate, setGraceUntilDate] = useState(
    stay?.grace_until_date || addDaysISO(todayISO(), 3)
  );
  const [graceNotes, setGraceNotes] = useState(stay?.grace_notes || '');

  const [vacateDate, setVacateDate] = useState(todayISO());
  const [exitType, setExitType] = useState('VACATED');
  const [exitReason, setExitReason] = useState('');
  const [scrubKyc, setScrubKyc] = useState(true);
  const [useVacateProrata, setUseVacateProrata] = useState(true);
  const [deductionAmt, setDeductionAmt] = useState(0);
  const [deductionReason, setDeductionReason] = useState('');
  const [refundNowAdmin, setRefundNowAdmin] = useState(false);
  const [refundMode, setRefundMode] = useState('UPI');
  const [refundRef, setRefundRef] = useState('');
  const [restoreSharingTarget, setRestoreSharingTarget] = useState(null);

  const [photoData, setPhotoData] = useState('');
  const [idFrontData, setIdFrontData] = useState('');
  const [idBackData, setIdBackData] = useState('');
  const [regFormData, setRegFormData] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!stay) return;
    setSubView('SUMMARY');
    setRevealId(false);
    setEditName(tenant?.full_name || '');
    setEditPhone(tenant?.phone || '');
    setEditEmergency(tenant?.emergency_contact || '');
    setMonthlyRent(Number(stay.monthly_rent || unit?.rent_2_sharing || 10500));
    setCycleDay(Number(stay.billing_cycle_day ?? 1));
    setSecDeposit(Number(stay.security_deposit_expected || 0));
    setEditDivisorMode(stay.prorata_divisor_mode || 'STANDARD_30');
    setGraceUntilDate(stay.grace_until_date || addDaysISO(todayISO(), 3));
    setGraceNotes(stay.grace_notes || '');
    setExitType('VACATED');
    setExitReason('');
    setScrubKyc(true);
    setRestoreSharingTarget(null);
    setPhotoData(tenant?.photo_data || '');
    setIdFrontData(tenant?.id_front_data || '');
    setIdBackData(tenant?.id_back_data || '');
    setRegFormData(tenant?.reg_form_data || '');
    setError('');
  }, [
    stay?.id,
    stay?.monthly_rent,
    stay?.billing_cycle_day,
    stay?.security_deposit_expected,
    stay?.prorata_divisor_mode,
    stay?.grace_until_date,
    stay?.grace_notes,
    tenant?.full_name,
    tenant?.phone,
    tenant?.emergency_contact,
    tenant?.photo_data,
    tenant?.id_front_data,
    tenant?.id_back_data,
    tenant?.reg_form_data,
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

  const activeSharing = Number(unit.active_sharing || unit.sharing_capacity || 2);
  const maxCapacity = Number(unit.max_capacity || 4);
  const otherActiveStaysInUnit = data.stays.filter(
    (s) =>
      s.unit_id === unit.id &&
      String(s.status || '').toUpperCase() === 'ACTIVE' &&
      s.id !== stay.id
  );
  const isLastOccupantBelowMax =
    otherActiveStaysInUnit.length === 0 && activeSharing < maxCapacity;
  const restoreOptions = [2, 3, 4].filter((n) => n > activeSharing && n <= maxCapacity);

  const unitDefaultRent =
    activeSharing === 1
      ? Number(unit.rent_1_sharing)
      : activeSharing === 3
      ? Number(unit.rent_3_sharing)
      : activeSharing >= 4
      ? Number(unit.rent_4_sharing)
      : Number(unit.rent_2_sharing);

  const rawGovId = tenant?.id_number || tenant?.id_proof_number || '';
  const govIdType = tenant?.id_type || tenant?.id_proof_type || 'AADHAAR_VID';
  const depositBalance = deposit
    ? Math.max(0, Number(deposit.expected_amount || 0) - Number(deposit.paid_amount || 0))
    : 0;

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

  const handleOpenPolicePacket = () => {
    const win = window.open('', '_blank', 'width=820,height=960');
    if (!win) return;
    const pgName = settings.pg_name || 'White Palace Executive Ladies PG';
    const pgAddress = settings.pg_address || '';
    const pgPhone = settings.pg_phone || '';
    const imgBlock = (title, src) =>
      src
        ? `<div class="doc"><h4>${title}</h4><img src="${src}" /></div>`
        : `<div class="doc empty"><h4>${title}</h4><p>Not uploaded</p></div>`;

    win.document.write(`<!doctype html>
<html>
<head>
  <title>Police Verification Packet - ${tenant?.full_name || 'Resident'}</title>
  <style>
    body { font-family: system-ui, sans-serif; color: #0f172a; margin: 24px; }
    .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f766e; padding-bottom: 12px; margin-bottom: 16px; }
    .btn { background: #0f766e; color: #fff; border: 0; padding: 10px 16px; border-radius: 8px; font-weight: 700; cursor: pointer; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 13px; margin-bottom: 16px; background: #f8fafc; padding: 12px; border-radius: 8px; }
    .docs { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .doc { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; text-align: center; }
    .doc img { max-width: 100%; max-height: 260px; object-fit: contain; }
    .doc h4 { margin: 0 0 8px; font-size: 12px; color: #334155; }
    .empty p { color: #94a3b8; font-size: 12px; padding: 40px 0; }
    @media print { .btn { display: none; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h2 style="margin:0">${pgName} — Police Verification Packet</h2>
      <p style="margin:4px 0 0;font-size:12px;color:#475569">${pgAddress} • ${pgPhone}</p>
    </div>
    <button class="btn" onclick="window.print()">Print / Save PDF</button>
  </div>
  <div class="grid">
    <div><strong>Resident Name:</strong> ${tenant?.full_name || '—'}</div>
    <div><strong>Mobile:</strong> ${tenant?.phone || '—'}</div>
    <div><strong>Emergency Contact:</strong> ${tenant?.emergency_contact || '—'}</div>
    <div><strong>Room &amp; Bed:</strong> ${unit.name} (${bed.bed_label})</div>
    <div><strong>Check-in Date:</strong> ${formatDateDisplay(stay.check_in_date)}</div>
    <div><strong>ID Type &amp; Number:</strong> ${govIdType} — ${rawGovId || '—'}</div>
  </div>
  <div class="docs">
    ${imgBlock('Tenant Photograph', tenant?.photo_data)}
    ${imgBlock('ID Proof (Front)', tenant?.id_front_data)}
    ${imgBlock('ID Proof (Back — Address)', tenant?.id_back_data)}
    ${imgBlock('Signed PG Registration Form', tenant?.reg_form_data)}
  </div>
</body>
</html>`);
    win.document.close();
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

          <div className="mt-2 flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-[11px]">
            <span>
              <strong>{govIdType}:</strong>{' '}
              <span className="font-mono">
                {revealId && isAdmin ? rawGovId || '—' : maskGovId(rawGovId)}
              </span>
            </span>
            {isAdmin && rawGovId && (
              <button
                type="button"
                onClick={() => setRevealId((v) => !v)}
                className="inline-flex items-center gap-1 font-bold text-teal-700"
              >
                {revealId ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {revealId ? 'Hide' : 'Reveal'}
              </button>
            )}
          </div>

          {depositBalance > 0 && (
            <div className="mt-2 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900">
              Deposit Pending: {formatINR(depositBalance)}
            </div>
          )}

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
          <div className="space-y-2.5">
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
                  <Share2 className="h-3.5 w-3.5" /> Send WhatsApp Receipt
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSubView('KYC')}
                className="pg-btn-secondary text-xs"
              >
                <FileCheck className="h-4 w-4 text-teal-700" /> KYC Photos
              </button>
              <button
                type="button"
                onClick={handleOpenPolicePacket}
                className="pg-btn-secondary border-indigo-200 bg-indigo-50/70 text-xs text-indigo-900"
              >
                <FileCheck className="h-4 w-4" /> Police Packet
              </button>
            </div>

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
                      onClick={() => setSubView('EDIT_STAY')}
                      className="pg-btn-secondary border-teal-300 bg-teal-50 text-teal-900"
                    >
                      <Edit3 className="h-4 w-4" /> Edit Guest Name / Phone
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubView('GRACE')}
                      className="pg-btn-secondary border-amber-300 bg-amber-50 text-amber-900"
                    >
                      <Clock className="h-4 w-4" /> Admin: Set / Extend Grace Period
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubView('VACATE')}
                      className="pg-btn-primary bg-slate-800"
                    >
                      <LogOut className="h-4 w-4" /> Admin: Vacate / Evict Daily Guest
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
                      <Edit3 className="h-4 w-4" /> Edit Resident / Phone / Rent / Cycle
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
                      <LogOut className="h-4 w-4" /> Admin: Vacate / Evict Resident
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
                    await softDeleteStayCascadeAdmin({ role, stay });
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

        {subView === 'KYC' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction(async () => {
                await createOrUpdateTenant({
                  existingTenantId: tenant.id,
                  tenantData: {
                    photo_data: photoData,
                    id_front_data: idFrontData,
                    id_back_data: idBackData,
                    reg_form_data: regFormData
                  },
                  role
                });
                setSubView('SUMMARY');
              });
            }}
            className="space-y-2.5 text-xs"
          >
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
              label="4. Signed PG Registration Form"
              value={regFormData}
              onChange={setRegFormData}
              captureMode="environment"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubView('SUMMARY')}
                className="pg-btn-secondary flex-1"
              >
                Back
              </button>
              <button type="submit" disabled={busy} className="pg-btn-primary flex-1">
                Save KYC Photos
              </button>
            </div>
          </form>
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
              const phoneCheck = validateIndianPhone(editPhone);
              if (!phoneCheck.valid) {
                setError(phoneCheck.error);
                return;
              }
              let normalizedEmergency = '';
              if (editEmergency.trim()) {
                const emergCheck = validateIndianPhone(editEmergency);
                if (!emergCheck.valid) {
                  setError(`Emergency Contact: ${emergCheck.error}`);
                  return;
                }
                normalizedEmergency = emergCheck.normalized;
              }

              runAction(async () => {
                if (tenant?.id) {
                  await createOrUpdateTenant({
                    existingTenantId: tenant.id,
                    tenantData: {
                      full_name: editName.trim(),
                      phone: phoneCheck.normalized,
                      emergency_contact: normalizedEmergency
                    },
                    role
                  });
                }
                if (stay.stay_type === 'MONTHLY') {
                  await updateTenantStayTerms({
                    role,
                    stay,
                    monthlyRent,
                    billingCycleDay: cycleDay,
                    prorataDivisorMode: editDivisorMode,
                    securityDepositExpected: secDeposit,
                    deposit
                  });
                }
                setSubView('SUMMARY');
              });
            }}
            className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-xs"
          >
            <p className="font-bold text-teal-900">
              Edit Resident &amp; Terms ({bed.bed_label})
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="pg-label">Full Name *</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="pg-input font-bold"
                  required
                />
              </div>
              <div>
                <label className="pg-label">Mobile (10-digit) *</label>
                <input
                  type="tel"
                  inputMode="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="pg-input font-bold"
                  required
                />
              </div>
            </div>
            <div>
              <label className="pg-label">Emergency Contact (Optional)</label>
              <input
                type="tel"
                inputMode="tel"
                value={editEmergency}
                onChange={(e) => setEditEmergency(e.target.value)}
                placeholder="Parent / Guardian 10-digit #"
                className="pg-input"
              />
            </div>

            {stay.stay_type === 'MONTHLY' && (
              <>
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
              </>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubView('SUMMARY')}
                className="pg-btn-secondary flex-1"
              >
                Cancel
              </button>
              <button type="submit" disabled={busy} className="pg-btn-primary flex-1">
                Save Changes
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
              if (!exitReason.trim()) {
                setError('Please enter a reason for vacating or evicting.');
                return;
              }
              runAction(async () => {
                const netRefund =
                  refundNowAdmin && deposit
                    ? Math.max(0, Number(deposit.paid_amount || 0) - Number(deductionAmt || 0))
                    : 0;

                if (stay.stay_type === 'DAILY') {
                  await checkoutDailyStay({
                    role,
                    stay,
                    bed,
                    unit,
                    tenant,
                    checkoutDate: vacateDate,
                    exitType,
                    exitReason,
                    refundedAmount: netRefund,
                    scrubKycBlobs: scrubKyc
                  });
                } else {
                  await vacateMonthlyStay({
                    role,
                    stay,
                    vacateDate,
                    latestInvoice,
                    deposit,
                    tenant,
                    unit,
                    bed,
                    exitType,
                    exitReason,
                    refundedAmount: netRefund,
                    scrubKycBlobs: scrubKyc,
                    divisorMode: stayDivisorMode,
                    deductionAmount: deductionAmt,
                    deductionReason,
                    createMidCycleProrata: Boolean(useVacateProrata && vacatePreview)
                  });
                }

                if (refundNowAdmin && deposit) {
                  await approveAndRefundDeposit({
                    role,
                    deposit,
                    deductionAmount: deductionAmt,
                    deductionReason,
                    refundedAmount: netRefund,
                    refundMode,
                    refundReference: refundRef,
                    refundDate: vacateDate
                  });
                }

                if (restoreSharingTarget && restoreSharingTarget > activeSharing) {
                  await updateRoomCapacityAndSharing({
                    role,
                    unitId: unit.id,
                    maxCapacity,
                    activeSharing: restoreSharingTarget
                  });
                }

                onClose();
              });
            }}
            className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="pg-label">Exit Type *</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {['VACATED', 'EVICTED'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setExitType(t)}
                      className={`tap-target rounded-xl border text-[11px] font-bold ${
                        exitType === t
                          ? t === 'EVICTED'
                            ? 'border-rose-700 bg-rose-700 text-white'
                            : 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {t === 'VACATED' ? 'Vacated' : 'Evicted'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="pg-label">Exit Date</label>
                <input
                  type="date"
                  value={vacateDate}
                  onChange={(e) => setVacateDate(e.target.value)}
                  className="pg-input"
                  required
                />
              </div>
            </div>

            <div>
              <label className="pg-label">Reason *</label>
              <input
                type="text"
                value={exitReason}
                onChange={(e) => setExitReason(e.target.value)}
                placeholder="e.g., Relocated for job / Rules violation"
                className="pg-input"
                required
              />
            </div>

            {isLastOccupantBelowMax && restoreOptions.length > 0 && (
              <div className="space-y-2 rounded-xl border border-teal-300 bg-teal-50 p-2.5">
                <p className="font-bold text-teal-900">
                  Last occupant leaving ({activeSharing === 1 ? 'Single Share' : `${activeSharing}-Share`} of Cap {maxCapacity}). Switch room back to:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRestoreSharingTarget(null)}
                    className={`tap-target rounded-lg border px-2.5 text-[11px] font-bold ${
                      restoreSharingTarget === null
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    Keep {activeSharing === 1 ? 'Single' : `${activeSharing}-Share`}
                  </button>
                  {restoreOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setRestoreSharingTarget(opt)}
                      className={`tap-target rounded-lg border px-2.5 text-[11px] font-bold ${
                        restoreSharingTarget === opt
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-teal-300 bg-white text-teal-900'
                      }`}
                    >
                      {opt}-Sharing
                    </button>
                  ))}
                </div>
              </div>
            )}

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

            <label className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={scrubKyc}
                onChange={(e) => setScrubKyc(e.target.checked)}
                className="h-4 w-4 accent-rose-700"
              />
              <span>Scrub KYC photo blobs on exit (export backup first if needed)</span>
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubView('SUMMARY')}
                className="pg-btn-secondary flex-1"
              >
                Back
              </button>
              <button type="submit" disabled={busy} className="pg-btn-primary flex-1 bg-rose-700">
                Confirm {exitType === 'EVICTED' ? 'Eviction' : 'Vacate'}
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