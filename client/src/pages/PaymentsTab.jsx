import React, { useMemo, useState } from 'react';
import { Edit3, Image as ImageIcon, IndianRupee, Share2, ShieldCheck, Trash2 } from 'lucide-react';
import { formatDateDisplay, formatINR } from '../domain/formatters.js';
import {
  buildDepositWhatsAppText,
  buildInvoiceWhatsAppText,
  openWhatsAppShare
} from '../domain/whatsapp.js';
import {
  AdminDepositRefundModal,
  AdminInvoiceAdjustModal,
  LogDepositPaymentModal,
  LogInvoicePaymentModal
} from '../components/PaymentModals.jsx';
import { ModalSheet } from '../components/ModalSheet.jsx';
import { softDeleteRecordAdmin } from '../services/ledgerActions.js';

const INVOICE_BADGE = {
  PAID: { label: 'Paid', cls: 'bg-emerald-100 text-emerald-800' },
  OVERDUE: { label: 'Overdue', cls: 'bg-rose-100 text-rose-700' },
  DUE_TODAY: { label: 'Due Today', cls: 'bg-orange-100 text-orange-800' },
  DUE_SOON: { label: 'Due Soon', cls: 'bg-amber-100 text-amber-800' },
  PARTIAL: { label: 'Partial', cls: 'bg-amber-100 text-amber-800' },
  SCHEDULED: { label: 'Scheduled', cls: 'bg-slate-200 text-slate-700' }
};

/**
 * Payments, Rent Cycles, Daily Stay Bills, Security Deposits, and Transaction Ledger
 * with accurate Partial filtering (paid_amount > 0 && balance > 0), Deposit Pending badges,
 * Billing Cycle + Paid On dates, UPI screenshot previews, and explicit Send WhatsApp buttons.
 * @param {object} props
 */
export function PaymentsTab({ data, role }) {
  const isAdmin = role === 'ADMIN';
  const [section, setSection] = useState('INVOICES');
  const [statusFilter, setStatusFilter] = useState('OPEN');

  const [payInvoiceTarget, setPayInvoiceTarget] = useState(null);
  const [adjustInvoiceTarget, setAdjustInvoiceTarget] = useState(null);
  const [payDepositTarget, setPayDepositTarget] = useState(null);
  const [refundDepositTarget, setRefundDepositTarget] = useState(null);
  const [previewProofSrc, setPreviewProofSrc] = useState('');

  const depositByStayId = useMemo(() => {
    const map = {};
    for (const dep of data.enrichedDeposits) {
      map[dep.stay_id] = dep;
    }
    return map;
  }, [data.enrichedDeposits]);

  const invoiceById = useMemo(() => {
    const map = {};
    for (const inv of data.enrichedInvoices) {
      map[inv.id] = inv;
    }
    return map;
  }, [data.enrichedInvoices]);

  const latestPaymentByInvoiceId = useMemo(() => {
    const map = {};
    for (const p of data.payments) {
      if (p.invoice_id && !map[p.invoice_id]) {
        map[p.invoice_id] = p;
      }
    }
    return map;
  }, [data.payments]);

  const filteredInvoices = useMemo(() => {
    return data.enrichedInvoices.filter((inv) => {
      if (inv.status === 'VOID') return false;
      const paidAmt = Number(inv.amount_paid || 0);
      const balanceAmt = Number(inv.balance || 0);

      if (statusFilter === 'ALL') return true;
      if (statusFilter === 'OPEN') return balanceAmt > 0;
      if (statusFilter === 'PARTIAL') return paidAmt > 0 && balanceAmt > 0;
      if (statusFilter === 'PAID') return balanceAmt <= 0;
      if (statusFilter === 'DUE_SOON') {
        return inv.computedStatus === 'DUE_SOON' || inv.computedStatus === 'DUE_TODAY';
      }
      return inv.computedStatus === statusFilter;
    });
  }, [data.enrichedInvoices, statusFilter]);

  const handleDeletePaymentAdmin = async (paymentId) => {
    if (!isAdmin) return;
    await softDeleteRecordAdmin({ role, table: 'payments', id: paymentId });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {[
          { id: 'INVOICES', label: 'Rent & Daily' },
          { id: 'DEPOSITS', label: 'Deposits' },
          { id: 'HISTORY', label: 'Transactions' }
        ].map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id)}
            className={`tap-target rounded-lg text-xs font-bold transition ${
              section === s.id ? 'bg-teal-700 text-white' : 'text-slate-600'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {section === 'INVOICES' && (
        <div className="space-y-3">
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {[
              { id: 'OPEN', label: 'Due / Open' },
              { id: 'OVERDUE', label: 'Overdue' },
              { id: 'DUE_SOON', label: 'Due Soon' },
              { id: 'SCHEDULED', label: 'Scheduled' },
              { id: 'PARTIAL', label: 'Partial' },
              { id: 'PAID', label: 'Paid' },
              { id: 'ALL', label: 'All' }
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`tap-target shrink-0 rounded-xl px-3 text-xs font-bold ${
                  statusFilter === f.id
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredInvoices.length === 0 ? (
            <div className="pg-card border-dashed text-center text-xs text-slate-500">
              No invoices matching &ldquo;{statusFilter}&rdquo;.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredInvoices.map((inv) => {
                const isPartial = Number(inv.amount_paid || 0) > 0 && Number(inv.balance || 0) > 0;
                const displayStatus = isPartial ? 'PARTIAL' : inv.computedStatus;
                const badge = INVOICE_BADGE[displayStatus] || INVOICE_BADGE.SCHEDULED;
                const dep = depositByStayId[inv.stay_id];
                const depositPending = dep ? Number(dep.balance || 0) : 0;
                const latestPay = latestPaymentByInvoiceId[inv.id];

                return (
                  <div key={inv.id} className="pg-card space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-sm font-bold text-slate-900">
                            {inv.tenant_name}
                          </h3>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          {depositPending > 0 && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                              Deposit Pending: {formatINR(depositPending)}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {inv.unit_name} ({inv.bed_label})
                        </p>
                        <p className="text-[11px] font-medium text-slate-700">
                          <strong>Billing Cycle:</strong> {formatDateDisplay(inv.period_start)} –{' '}
                          {formatDateDisplay(inv.period_end)} ({inv.total_days}d)
                        </p>
                        {latestPay && (
                          <p className="text-[11px] font-medium text-emerald-800">
                            <strong>Paid On:</strong>{' '}
                            {formatDateDisplay(latestPay.paid_on || latestPay.payment_date)} (
                            {latestPay.payment_mode}
                            {latestPay.transaction_ref ? ` • UTR ${latestPay.transaction_ref}` : ''})
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-extrabold text-slate-900">
                          {formatINR(inv.balance > 0 ? inv.balance : inv.net_payable)}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {inv.balance > 0
                            ? `Paid ${formatINR(inv.amount_paid)} / ${formatINR(inv.net_payable)}`
                            : 'Settled'}
                        </p>
                      </div>
                    </div>

                    {inv.formula_breakdown && (
                      <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700">
                        {inv.formula_breakdown}
                      </p>
                    )}

                    {(Number(inv.addons_amount) > 0 || Number(inv.discount_amount) > 0) && (
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        {Number(inv.addons_amount) > 0 && (
                          <span className="rounded bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                            +{formatINR(inv.addons_amount)} ({inv.addons_description || 'Add-ons'})
                          </span>
                        )}
                        {Number(inv.discount_amount) > 0 && (
                          <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
                            -{formatINR(inv.discount_amount)} ({inv.promo_code || 'Promo'})
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      {inv.balance > 0 && (
                        <button
                          type="button"
                          onClick={() => setPayInvoiceTarget(inv)}
                          className="pg-btn-primary flex-1 py-1.5 text-xs"
                        >
                          <IndianRupee className="h-3.5 w-3.5" /> Pay
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setAdjustInvoiceTarget(inv)}
                          className="pg-btn-secondary border-teal-200 text-teal-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Adjust
                        </button>
                      )}
                      {latestPay?.screenshot_data && (
                        <button
                          type="button"
                          onClick={() => setPreviewProofSrc(latestPay.screenshot_data)}
                          className="pg-btn-secondary text-slate-700"
                        >
                          <ImageIcon className="h-3.5 w-3.5" /> Proof
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsAppShare({
                            phone: inv.tenant_phone,
                            message: buildInvoiceWhatsAppText({
                              pgName: data.settingsMap.pg_name,
                              tenantName: inv.tenant_name,
                              roomLabel: inv.unit_name,
                              bedLabel: inv.bed_label,
                              invoice: inv,
                              deposit: dep,
                              recentPayment: latestPay
                            })
                          })
                        }
                        className="pg-btn-secondary border-emerald-200 text-emerald-700"
                      >
                        <Share2 className="h-3.5 w-3.5" /> Send WhatsApp Receipt
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'DEPOSITS' && (
        <div className="space-y-2.5">
          {data.enrichedDeposits.length === 0 ? (
            <div className="pg-card border-dashed text-center text-xs text-slate-500">
              No security or key deposits recorded yet.
            </div>
          ) : (
            data.enrichedDeposits.map((dep) => (
              <div key={dep.id} className="pg-card space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-bold text-slate-900">{dep.tenant_name}</p>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {dep.refund_status}
                      </span>
                      {dep.balance > 0 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          Deposit Pending: {formatINR(dep.balance)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {dep.unit_name} ({dep.bed_label}) •{' '}
                      {dep.deposit_type === 'DAILY_KEY_DEPOSIT'
                        ? 'Key / Linen Deposit'
                        : 'Security Deposit'}
                    </p>
                  </div>
                  <div className="text-right text-xs">
                    <p className="font-extrabold text-slate-900">
                      Paid {formatINR(dep.paid_amount)}
                    </p>
                    <p className="text-slate-500">of {formatINR(dep.expected_amount)}</p>
                  </div>
                </div>

                {Number(dep.refunded_amount) > 0 && (
                  <p className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800">
                    Refunded {formatINR(dep.refunded_amount)} via {dep.refund_mode} on{' '}
                    {formatDateDisplay(dep.refund_date)}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {dep.balance > 0 && dep.refund_status === 'HELD' && (
                    <button
                      type="button"
                      onClick={() => setPayDepositTarget(dep)}
                      className="pg-btn-primary flex-1 py-1.5 text-xs"
                    >
                      Collect Pending ({formatINR(dep.balance)})
                    </button>
                  )}
                  {isAdmin &&
                    Number(dep.paid_amount) > 0 &&
                    (dep.refund_status === 'HELD' || dep.refund_status === 'PENDING_REFUND') && (
                      <button
                        type="button"
                        onClick={() => setRefundDepositTarget(dep)}
                        className="pg-btn-secondary border-teal-300 bg-teal-50 text-teal-800"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" /> Approve Refund
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() =>
                      openWhatsAppShare({
                        phone: dep.tenant_phone,
                        message: buildDepositWhatsAppText({
                          pgName: data.settingsMap.pg_name,
                          tenantName: dep.tenant_name,
                          roomLabel: dep.unit_name,
                          bedLabel: dep.bed_label,
                          deposit: dep
                        })
                      })
                    }
                    className="pg-btn-secondary border-emerald-200 text-emerald-700"
                  >
                    <Share2 className="h-3.5 w-3.5" /> Send WhatsApp Receipt
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'HISTORY' && (
        <div className="space-y-2">
          {data.payments.length === 0 ? (
            <div className="pg-card border-dashed text-center text-xs text-slate-500">
              No payment transactions logged yet.
            </div>
          ) : (
            data.payments.map((p) => {
              const tenant = data.tenantById[p.tenant_id];
              const linkedInv = p.invoice_id ? invoiceById[p.invoice_id] : null;
              const isRefund = p.payment_category === 'DEPOSIT_REFUND';
              return (
                <div
                  key={p.id}
                  className="pg-card flex items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate font-bold text-slate-900">
                      {tenant?.full_name || 'Resident'} •{' '}
                      <span className="font-semibold text-slate-600">{p.payment_category}</span>
                    </p>
                    {linkedInv && (
                      <p className="text-[11px] text-slate-600">
                        <strong>Billing Cycle:</strong> {formatDateDisplay(linkedInv.period_start)}{' '}
                        – {formatDateDisplay(linkedInv.period_end)}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      <strong>Paid On:</strong> {formatDateDisplay(p.paid_on || p.payment_date)} (
                      {p.payment_mode}
                      {p.transaction_ref ? ` • UTR ${p.transaction_ref}` : ''})
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {p.screenshot_data && (
                      <button
                        type="button"
                        onClick={() => setPreviewProofSrc(p.screenshot_data)}
                        className="tap-target flex items-center justify-center rounded-lg border border-slate-200 px-2 text-slate-600"
                        title="View UPI Screenshot"
                      >
                        <ImageIcon className="h-4 w-4" />
                      </button>
                    )}
                    <span
                      className={`text-sm font-extrabold ${
                        isRefund ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {isRefund ? '-' : '+'}
                      {formatINR(p.amount)}
                    </span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDeletePaymentAdmin(p.id)}
                        className="tap-target flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50"
                        title="Admin: Soft-delete payment"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {payInvoiceTarget && (
        <LogInvoicePaymentModal
          invoice={payInvoiceTarget}
          stay={data.stayById[payInvoiceTarget.stay_id] || null}
          role={role}
          settingsMap={data.settingsMap}
          onClose={() => setPayInvoiceTarget(null)}
        />
      )}

      {adjustInvoiceTarget && isAdmin && (
        <AdminInvoiceAdjustModal
          invoice={adjustInvoiceTarget}
          promos={data.promos}
          role={role}
          onClose={() => setAdjustInvoiceTarget(null)}
        />
      )}

      {payDepositTarget && (
        <LogDepositPaymentModal
          deposit={payDepositTarget}
          role={role}
          settingsMap={data.settingsMap}
          onClose={() => setPayDepositTarget(null)}
        />
      )}

      {refundDepositTarget && isAdmin && (
        <AdminDepositRefundModal
          deposit={refundDepositTarget}
          role={role}
          settingsMap={data.settingsMap}
          onClose={() => setRefundDepositTarget(null)}
        />
      )}

      {previewProofSrc && (
        <ModalSheet
          open
          onClose={() => setPreviewProofSrc('')}
          title="UPI Payment Screenshot"
        >
          <img
            src={previewProofSrc}
            alt="UPI Payment Proof"
            className="w-full rounded-xl border border-slate-200 object-contain"
          />
        </ModalSheet>
      )}
    </div>
  );
}