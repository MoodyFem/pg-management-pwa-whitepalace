import React, { useState } from 'react';
import { Plus, Power, Tag, Trash2 } from 'lucide-react';
import { ModalSheet } from './ModalSheet.jsx';
import { formatDateDisplay, formatINR, todayISO } from '../domain/formatters.js';
import { savePromoAdmin, softDeleteRecordAdmin } from '../services/ledgerActions.js';

/**
 * Admin-only Promos & Offers manager. Returns null for non-Admin roles.
 * Supports creating, toggling, and soft-deleting Flat (₹) or Percent (%) discounts.
 * @param {object} props
 * @param {object} props.data
 * @param {'ADMIN'|'STAFF'} props.role
 */
export function PromosPanel({ data, role }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState('FLAT');
  const [discountValue, setDiscountValue] = useState('500');
  const [appliesTo, setAppliesTo] = useState('FIRST_MONTH');
  const [validFrom, setValidFrom] = useState(todayISO());
  const [validTo, setValidTo] = useState('2028-12-31');
  const [usageLimit, setUsageLimit] = useState('100');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (role !== 'ADMIN') return null;

  const resetForm = () => {
    setCode('');
    setTitle('');
    setDescription('');
    setDiscountType('FLAT');
    setDiscountValue('500');
    setAppliesTo('FIRST_MONTH');
    setValidFrom(todayISO());
    setValidTo('2028-12-31');
    setUsageLimit('100');
    setError('');
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await savePromoAdmin({
        role,
        promoData: {
          code: code.trim().toUpperCase(),
          title: title.trim(),
          description: description.trim(),
          discount_type: discountType,
          discount_value: Number(discountValue),
          applies_to: appliesTo,
          valid_from: validFrom,
          valid_to: validTo,
          usage_limit: Number(usageLimit || 100),
          is_active: 1
        }
      });
      resetForm();
      setModalOpen(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (promo) => {
    await savePromoAdmin({
      role,
      existingId: promo.id,
      promoData: { is_active: Number(promo.is_active) === 1 ? 0 : 1 }
    });
  };

  const handleDelete = async (promo) => {
    await softDeleteRecordAdmin({ role, table: 'promos', id: promo.id });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-extrabold text-slate-900">Promos &amp; Offers</h2>
          <p className="text-xs text-slate-500">Admin-only discounts for Rent &amp; Deposits</p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setModalOpen(true);
          }}
          className="pg-btn-primary w-auto px-3 text-xs"
        >
          <Plus className="h-4 w-4" /> New Promo
        </button>
      </div>

      {data.promos.length === 0 ? (
        <div className="pg-card border-dashed text-center text-xs text-slate-500">
          No promo codes created yet.
        </div>
      ) : (
        <div className="space-y-2.5">
          {data.promos.map((p) => {
            const active = Number(p.is_active) === 1;
            return (
              <div key={p.id} className="pg-card space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-0.5 font-mono font-extrabold text-teal-800">
                        <Tag className="h-3 w-3" /> {p.code}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {active ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <p className="mt-1 font-bold text-slate-900">{p.title}</p>
                    <p className="text-[11px] text-slate-500">
                      Applies to: {p.applies_to} • Valid {formatDateDisplay(p.valid_from)} –{' '}
                      {formatDateDisplay(p.valid_to)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-teal-800">
                      {p.discount_type === 'PERCENT'
                        ? `${p.discount_value}% OFF`
                        : `${formatINR(p.discount_value)} OFF`}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Used {p.times_used} / {p.usage_limit}
                    </p>
                  </div>
                </div>

                <div className="flex gap-2 border-t border-slate-100 pt-2">
                  <button
                    type="button"
                    onClick={() => handleToggleActive(p)}
                    className="pg-btn-secondary flex-1"
                  >
                    <Power className="h-3.5 w-3.5" /> {active ? 'Pause' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(p)}
                    className="pg-btn-secondary border-rose-200 text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ModalSheet
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create Promo Code"
        subtitle="Admin-only discount rule"
      >
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="pg-label">Promo Code *</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g., SAVE500"
                className="pg-input font-mono font-bold uppercase"
                required
              />
            </div>
            <div>
              <label className="pg-label">Applies To</label>
              <select
                value={appliesTo}
                onChange={(e) => setAppliesTo(e.target.value)}
                className="pg-input"
              >
                <option value="FIRST_MONTH">First Month / Pro-Rata</option>
                <option value="RECURRING_RENT">Recurring Rent</option>
                <option value="DEPOSIT">Security Deposit</option>
                <option value="ALL">All Bills</option>
              </select>
            </div>
          </div>

          <div>
            <label className="pg-label">Title *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Festive ₹500 Off"
              className="pg-input"
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="pg-label">Type</label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value)}
                className="pg-input"
              >
                <option value="FLAT">Flat ₹</option>
                <option value="PERCENT">Percent %</option>
              </select>
            </div>
            <div>
              <label className="pg-label">Value *</label>
              <input
                type="number"
                min="1"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="pg-input font-bold"
                required
              />
            </div>
            <div>
              <label className="pg-label">Usage Limit</label>
              <input
                type="number"
                min="1"
                value={usageLimit}
                onChange={(e) => setUsageLimit(e.target.value)}
                className="pg-input font-bold"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="pg-label">Valid From</label>
              <input
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                className="pg-input"
                required
              />
            </div>
            <div>
              <label className="pg-label">Valid To</label>
              <input
                type="date"
                value={validTo}
                onChange={(e) => setValidTo(e.target.value)}
                className="pg-input"
                required
              />
            </div>
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</p>
          )}

          <button type="submit" disabled={busy} className="pg-btn-primary">
            {busy ? 'Creating...' : 'Save Promo Code'}
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}