import React, { useState } from 'react';
import { CheckCircle2, Share2, ShieldCheck, Tag } from 'lucide-react';
import { dbClient } from '../db/dbClient.js';
import { ModalSheet } from './ModalSheet.jsx';
import { DocumentCaptureInput } from './DocumentCaptureInput.jsx';
import { formatDateDisplay, formatINR, todayISO } from '../domain/formatters.js';
import { validateUpiUtr } from '../domain/validators.js';
import {
  approveAndRefundDeposit,
  logDepositPayment,
  logInvoicePayment,
  updateInvoiceAdjustmentsAdmin
} from '../services/ledgerActions.js';

/**
 * Modal for recording partial or full payments against a Monthly or Daily Stay invoice.
 * Enforces 12-digit UPI UTR + optional screenshot capture and renders an explicit
 * one-tap "Send WhatsApp Receipt" button upon saving.
 * @param {object} props
 */
export function LogInvoicePaymentModal({ invoice, stay, role, settingsMap = {}, onClose }) {
  const [amount, setAmount] = useState(String(invoice.balance || 0));
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [screenshotData, setScreenshotData] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    let normalizedRef = transactionRef.trim();
    if (paymentMode === 'UPI') {
      const utrCheck = validateUpiUtr(normalizedRef);
      if (!utrCheck.valid) {
        setError(utrCheck.error);
        return;
      }
      normalizedRef = utrCheck.normalized;
    }

    setBusy(true);
    try {
      const res = await logInvoicePayment({
        role,
        invoice,
        stay,
        amount: Number(amount),
        paymentMode,
        transactionRef: normalizedRef,
        screenshotData: paymentMode === 'UPI' ? screenshotData : '',
        paymentDate,
        paidOn: paymentDate,
        pgName: settingsMap.pg_name || 'White Palace Executive Ladies PG',
        notes: notes.trim()
      });

      if (settingsMap.auto_whatsapp_receipt !== '0' && res.newStatus === 'PAID') {
        window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer');
      }

      setConfirmation({
        amountPaid: Number(amount),
        newStatus: res.newStatus,
        whatsappUrl: res.whatsappUrl
      });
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
      title="Log Rent / Stay Payment"
      subtitle={`${invoice.tenant_name} • ${invoice.unit_name} (${invoice.bed_label})`}
    >
      {confirmation ? (
        <div className="space-y-4 py-2 text-center text-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Payment Recorded</h3>
            <p className="mt-1 text-slate-600">
              {formatINR(confirmation.amountPaid)} saved • Status:{' '}
              <strong>{confirmation.newStatus}</strong>
            </p>
          </div>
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
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="font-semibold text-slate-800">{invoice.formula_breakdown}</p>
            <div className="mt-1.5 flex justify-between text-slate-600">
              <span>Net Payable: {formatINR(invoice.net_payable)}</span>
              <span className="font-bold text-rose-700">Balance: {formatINR(invoice.balance)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="pg-label">Amount Received (₹) *</label>
              <input
                type="number"
                min="1"
                max={invoice.balance > 0 ? invoice.balance : undefined}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="pg-input font-bold"
                required
              />
            </div>
            <div>
              <label className="pg-label">Paid On Date *</label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="pg-input"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="pg-label">Payment Mode</label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="pg-input"
              >
                <option value="UPI">UPI</option>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
            </div>
            <div>
              <label className="pg-label">
                {paymentMode === 'UPI' ? '12-Digit UPI UTR *' : 'Transaction Ref'}
              </label>
              <input
                type="text"
                inputMode={paymentMode === 'UPI' ? 'numeric' : 'text'}
                maxLength={paymentMode === 'UPI' ? 12 : 40}
                value={transactionRef}
                onChange={(e) => setTransactionRef(e.target.value)}
                placeholder={paymentMode === 'UPI' ? '12-digit UTR' : 'Receipt / Ref #'}
                className="pg-input font-mono"
                required={paymentMode === 'UPI'}
              />
            </div>
          </div>

          {paymentMode === 'UPI' && (
            <DocumentCaptureInput
              label="Snap / Upload UPI Screenshot (Optional)"
              value={screenshotData}
              onChange={setScreenshotData}
              captureMode="environment"
            />
          )}

          <div>
            <label className="pg-label">Notes (Optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Paid via GPay"
              className="pg-input"
            />
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</p>
          )}

          <button type="submit" disabled={busy} className="pg-btn-primary">
            <CheckCircle2 className="h-4 w-4" />
            <span>{busy ? 'Recording...' : `Record ${formatINR(amount || 0)} Payment`}</span>
          </button>
        </form>
      )}
    </ModalSheet>
  );
}

/**
 * Admin-only modal to add Electricity/Maintenance charges, apply a Promo code,
 * manually override pro-rata base rent, or Void / Mark an invoice as an error with reason.
 * @param {object} props
 */
export function AdminInvoiceAdjustModal({ invoice, promos, role, onClose }) {
  const [addonsAmount, setAddonsAmount] = useState(String(invoice.addons_amount || 0));
  const [addonsDescription, setAddonsDescription] = useState(invoice.addons_description || '');
  const [manualBaseAmount, setManualBaseAmount] = useState(String(invoice.base_amount || 0));
  const [overrideReason, setOverrideReason] = useState(invoice.override_reason || '');
  const [selectedPromoId, setSelectedPromoId] = useState(invoice.promo_id || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const activePromos = promos.filter((p) => Number(p.is_active) === 1);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const promo = activePromos.find((p) => p.id === selectedPromoId) || null;
      await updateInvoiceAdjustmentsAdmin({
        role,
        invoice,
        addonsAmount: Number(addonsAmount || 0),
        addonsDescription: addonsDescription.trim(),
        promo,
        manualBaseAmount: manualBaseAmount !== '' ? Number(manualBaseAmount) : null,
        overrideReason: overrideReason.trim()
      });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async () => {
    if (!overrideReason.trim()) {
      setError('Please enter a reason above to mark this entry as an error / void.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await dbClient.mutate(
        [
          {
            table: 'invoices',
            action: 'UPDATE',
            id: invoice.id,
            patch: {
              status: 'VOID',
              override_reason: `VOID: ${overrideReason.trim()}`
            }
          }
        ],
        role
      );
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
      title="Admin: Adjust Invoice"
      subtitle={`${invoice.tenant_name} • ${formatDateDisplay(invoice.period_start)} – ${formatDateDisplay(invoice.period_end)}`}
    >
      <form onSubmit={handleSave} className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="pg-label">Base / Pro-Rata Rent (₹)</label>
            <input
              type="number"
              min="0"
              value={manualBaseAmount}
              onChange={(e) => setManualBaseAmount(e.target.value)}
              className="pg-input font-bold"
              required
            />
          </div>
          <div>
            <label className="pg-label">Override / Void Reason</label>
            <input
              type="text"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="e.g. Duplicate entry"
              className="pg-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="pg-label">Add-ons (Electricity/Maint ₹)</label>
            <input
              type="number"
              min="0"
              value={addonsAmount}
              onChange={(e) => setAddonsAmount(e.target.value)}
              className="pg-input font-bold"
            />
          </div>
          <div>
            <label className="pg-label">Add-on Description</label>
            <input
              type="text"
              value={addonsDescription}
              onChange={(e) => setAddonsDescription(e.target.value)}
              placeholder="e.g., EB Bill"
              className="pg-input"
            />
          </div>
        </div>

        <div>
          <label className="pg-label flex items-center gap-1">
            <Tag className="h-3.5 w-3.5 text-teal-700" /> Apply Promo Code
          </label>
          <select
            value={selectedPromoId}
            onChange={(e) => setSelectedPromoId(e.target.value)}
            className="pg-input"
          >
            <option value="">No Promo</option>
            {activePromos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.title} (
                {p.discount_type === 'PERCENT'
                  ? `${p.discount_value}%`
                  : formatINR(p.discount_value)}
                )
              </option>
            ))}
          </select>
        </div>

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</p>
        )}

        <button type="submit" disabled={busy} className="pg-btn-primary">
          <ShieldCheck className="h-4 w-4" />
          <span>{busy ? 'Updating...' : 'Save Admin Adjustments'}</span>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={handleVoid}
          className="pg-btn-secondary w-full border-rose-200 bg-rose-50 text-rose-700"
        >
          Void / Mark as Error (Requires Reason Above)
        </button>
      </form>
    </ModalSheet>
  );
}

/**
 * Modal for collecting an incoming Security / Key Deposit payment with UPI UTR validation,
 * screenshot capture, and explicit one-tap WhatsApp receipt.
 * @param {object} props
 */
export function LogDepositPaymentModal({ deposit, role, settingsMap = {}, onClose }) {
  const [amount, setAmount] = useState(String(deposit.balance > 0 ? deposit.balance : 0));
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [screenshotData, setScreenshotData] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [confirmation, setConfirmation] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    let normalizedRef = transactionRef.trim();
    if (paymentMode === 'UPI') {
      const utrCheck = validateUpiUtr(normalizedRef);
      if (!utrCheck.valid) {
        setError(utrCheck.error);
        return;
      }
      normalizedRef = utrCheck.normalized;
    }

    setBusy(true);
    try {
      const res = await logDepositPayment({
        role,
        deposit,
        amount: Number(amount),
        paymentMode,
        transactionRef: normalizedRef,
        screenshotData: paymentMode === 'UPI' ? screenshotData : '',
        paymentDate,
        paidOn: paymentDate,
        pgName: settingsMap.pg_name || 'White Palace Executive Ladies PG'
      });

      setConfirmation({
        amountPaid: Number(amount),
        depositBalance: res.depositBalance,
        whatsappUrl: res.whatsappUrl
      });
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
      title="Collect Security Deposit"
      subtitle={`${deposit.tenant_name} • ${deposit.unit_name} (${deposit.bed_label})`}
    >
      {confirmation ? (
        <div className="space-y-4 py-2 text-center text-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Deposit Recorded</h3>
            <p className="mt-1 text-slate-600">{formatINR(confirmation.amountPaid)} collected.</p>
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
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="flex justify-between rounded-xl border border-slate-200 bg-slate-50 p-3">
            <span>
              Paid: <strong>{formatINR(deposit.paid_amount)}</strong> /{' '}
              {formatINR(deposit.expected_amount)}
            </span>
            <span className="font-bold text-amber-800">
              Deposit Pending: {formatINR(deposit.balance)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="pg-label">Amount (₹) *</label>
              <input
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="pg-input font-bold"
                required
              />
            </div>
            <div>
              <label className="pg-label">Paid On Date *</label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="pg-input"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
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
              maxLength={paymentMode === 'UPI' ? 12 : 40}
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              placeholder={paymentMode === 'UPI' ? '12-digit UTR *' : 'Txn Ref #'}
              className="pg-input font-mono"
              required={paymentMode === 'UPI'}
            />
          </div>

          {paymentMode === 'UPI' && (
            <DocumentCaptureInput
              label="Snap / Upload UPI Screenshot (Optional)"
              value={screenshotData}
              onChange={setScreenshotData}
              captureMode="environment"
            />
          )}

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</p>
          )}

          <button type="submit" disabled={busy} className="pg-btn-primary">
            {busy ? 'Saving...' : 'Record Deposit Payment'}
          </button>
        </form>
      )}
    </ModalSheet>
  );
}

/**
 * Admin-only modal for approving deductions and issuing a Security Deposit refund
 * with explicit one-tap WhatsApp receipt.
 * @param {object} props
 */
export function AdminDepositRefundModal({ deposit, role, settingsMap = {}, onClose }) {
  const [deductionAmount, setDeductionAmount] = useState(String(deposit.deduction_amount || 0));
  const [deductionReason, setDeductionReason] = useState(deposit.deduction_reason || '');
  const [refundMode, setRefundMode] = useState('UPI');
  const [refundReference, setRefundReference] = useState('');
  const [refundDate, setRefundDate] = useState(todayISO());
  const [confirmation, setConfirmation] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const netRefund = Math.max(0, Number(deposit.paid_amount || 0) - Number(deductionAmount || 0));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await approveAndRefundDeposit({
        role,
        deposit,
        deductionAmount: Number(deductionAmount || 0),
        deductionReason: deductionReason.trim(),
        refundedAmount: netRefund,
        refundMode,
        refundReference: refundReference.trim(),
        refundDate,
        pgName: settingsMap.pg_name || 'White Palace Executive Ladies PG'
      });
      setConfirmation({
        refundAmt: res.refundAmt,
        whatsappUrl: res.whatsappUrl
      });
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
      title="Admin: Approve Deposit Refund"
      subtitle={`${deposit.tenant_name} • Held: ${formatINR(deposit.paid_amount)}`}
    >
      {confirmation ? (
        <div className="space-y-4 py-2 text-center text-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <p className="text-sm font-bold text-slate-900">
            Refund Approved: {formatINR(confirmation.refundAmt)}
          </p>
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
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="pg-label">Deductions (₹)</label>
              <input
                type="number"
                min="0"
                max={deposit.paid_amount}
                value={deductionAmount}
                onChange={(e) => setDeductionAmount(e.target.value)}
                className="pg-input font-bold"
              />
            </div>
            <div>
              <label className="pg-label">Deduction Reason</label>
              <input
                type="text"
                value={deductionReason}
                onChange={(e) => setDeductionReason(e.target.value)}
                placeholder="Painting / Damages"
                className="pg-input"
              />
            </div>
          </div>

          <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 font-bold text-teal-900">
            Net Refundable Amount: {formatINR(netRefund)}
          </div>

          <div className="grid grid-cols-3 gap-2">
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
              value={refundReference}
              onChange={(e) => setRefundReference(e.target.value)}
              placeholder="UTR #"
              className="pg-input"
            />
            <input
              type="date"
              value={refundDate}
              onChange={(e) => setRefundDate(e.target.value)}
              className="pg-input"
            />
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</p>
          )}

          <button type="submit" disabled={busy} className="pg-btn-primary">
            <ShieldCheck className="h-4 w-4" />
            <span>{busy ? 'Issuing...' : `Approve & Refund ${formatINR(netRefund)}`}</span>
          </button>
        </form>
      )}
    </ModalSheet>
  );
}