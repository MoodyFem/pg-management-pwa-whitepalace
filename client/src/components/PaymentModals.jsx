import React, { useState } from 'react';
import { CheckCircle2, Share2, ShieldCheck, Tag } from 'lucide-react';
import { ModalSheet } from './ModalSheet.jsx';
import { formatDateDisplay, formatINR, formatShortDate, todayISO } from '../domain/formatters.js';
import {
  approveAndRefundDeposit,
  logDepositPayment,
  logInvoicePayment,
  updateInvoiceAdjustmentsAdmin
} from '../services/ledgerActions.js';
import {
  buildPaidConfirmationWhatsAppText,
  openWhatsAppShare
} from '../domain/whatsapp.js';

/**
 * Modal for recording partial or full payments against a Monthly or Daily Stay invoice.
 * Automatically opens WhatsApp Thank-You receipt when marked PAID (configurable).
 * @param {object} props
 */
export function LogInvoicePaymentModal({ invoice, stay, role, settingsMap = {}, onClose }) {
  const [amount, setAmount] = useState(String(invoice.balance || 0));
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [sendWhatsAppOnPaid, setSendWhatsAppOnPaid] = useState(
    settingsMap.auto_whatsapp_receipt !== '0'
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await logInvoicePayment({
        role,
        invoice,
        stay,
        amount: Number(amount),
        paymentMode,
        transactionRef: transactionRef.trim(),
        paymentDate,
        notes: notes.trim()
      });

      if (sendWhatsAppOnPaid && result.newStatus === 'PAID') {
        const periodLabel = `${formatShortDate(invoice.period_start)} – ${formatShortDate(
          invoice.period_end
        )}`;
        const message = buildPaidConfirmationWhatsAppText({
          pgName: settingsMap.pg_name || 'White Palace Executive Ladies PG',
          tenantName: invoice.tenant_name,
          amountPaid: Number(amount),
          roomNo: invoice.unit_number || invoice.unit_name,
          bedLabel: invoice.bed_label,
          periodLabel,
          invoiceId: invoice.id
        });
        openWhatsAppShare({ phone: invoice.tenant_phone, message });
      }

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
      title="Log Rent / Stay Payment"
      subtitle={`${invoice.tenant_name} • ${invoice.unit_name} (${invoice.bed_label})`}
    >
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
            <label className="pg-label">Payment Date</label>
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
            <label className="pg-label">Transaction Ref</label>
            <input
              type="text"
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              placeholder="UTR / Receipt #"
              className="pg-input"
            />
          </div>
        </div>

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

        <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 font-semibold text-emerald-900">
          <input
            type="checkbox"
            checked={sendWhatsAppOnPaid}
            onChange={(e) => setSendWhatsAppOnPaid(e.target.checked)}
            className="h-4 w-4 accent-emerald-700"
          />
          <Share2 className="h-3.5 w-3.5 text-emerald-700" />
          <span>Auto-open WhatsApp confirmation when Paid</span>
        </label>

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</p>
        )}

        <button type="submit" disabled={busy} className="pg-btn-primary">
          <CheckCircle2 className="h-4 w-4" />
          <span>{busy ? 'Recording...' : `Record ${formatINR(amount || 0)} Payment`}</span>
        </button>
      </form>
    </ModalSheet>
  );
}

/**
 * Admin-only modal to add Electricity/Maintenance charges, apply a Promo code,
 * or manually override pro-rata base rent on an invoice.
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
            <label className="pg-label">Override Reason</label>
            <input
              type="text"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Optional note"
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
      </form>
    </ModalSheet>
  );
}

/**
 * Modal for collecting an incoming Security / Key Deposit payment.
 * @param {object} props
 */
export function LogDepositPaymentModal({ deposit, role, onClose }) {
  const [amount, setAmount] = useState(String(deposit.balance > 0 ? deposit.balance : 0));
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await logDepositPayment({
        role,
        deposit,
        amount: Number(amount),
        paymentMode,
        transactionRef: transactionRef.trim(),
        paymentDate
      });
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
      title="Collect Security Deposit"
      subtitle={`${deposit.tenant_name} • ${deposit.unit_name} (${deposit.bed_label})`}
    >
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div className="flex justify-between rounded-xl border border-slate-200 bg-slate-50 p-3">
          <span>
            Paid: <strong>{formatINR(deposit.paid_amount)}</strong> /{' '}
            {formatINR(deposit.expected_amount)}
          </span>
          <span className="font-bold text-rose-700">Pending: {formatINR(deposit.balance)}</span>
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
            <label className="pg-label">Date</label>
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
            value={transactionRef}
            onChange={(e) => setTransactionRef(e.target.value)}
            placeholder="Txn Ref #"
            className="pg-input"
          />
        </div>

        {error && (
          <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</p>
        )}

        <button type="submit" disabled={busy} className="pg-btn-primary">
          {busy ? 'Saving...' : 'Record Deposit Payment'}
        </button>
      </form>
    </ModalSheet>
  );
}

/**
 * Admin-only modal for approving deductions and issuing a Security Deposit refund.
 * @param {object} props
 */
export function AdminDepositRefundModal({ deposit, role, onClose }) {
  const [deductionAmount, setDeductionAmount] = useState(String(deposit.deduction_amount || 0));
  const [deductionReason, setDeductionReason] = useState(deposit.deduction_reason || '');
  const [refundMode, setRefundMode] = useState('UPI');
  const [refundReference, setRefundReference] = useState('');
  const [refundDate, setRefundDate] = useState(todayISO());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const netRefund = Math.max(0, Number(deposit.paid_amount || 0) - Number(deductionAmount || 0));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await approveAndRefundDeposit({
        role,
        deposit,
        deductionAmount: Number(deductionAmount || 0),
        deductionReason: deductionReason.trim(),
        refundedAmount: netRefund,
        refundMode,
        refundReference: refundReference.trim(),
        refundDate
      });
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
      title="Admin: Approve Deposit Refund"
      subtitle={`${deposit.tenant_name} • Held: ${formatINR(deposit.paid_amount)}`}
    >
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
    </ModalSheet>
  );
}