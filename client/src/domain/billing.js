import { deterministicUUID } from '../db/uuid.js';
import {
  addDaysISO,
  diffDaysInclusive,
  diffDaysExclusive,
  formatDateDisplay,
  formatINR,
  formatShortDate,
  todayISO
} from './formatters.js';
import { calculateProRataRent, computeCycleEnd, computeNextCycleStart } from './prorata.js';

export function validatePromoForInvoice({ promo, invoiceType, today = todayISO() }) {
  if (!promo || promo.deleted_at || Number(promo.is_active) !== 1) {
    return { valid: false, reason: 'Promo code is inactive or unavailable.' };
  }
  if (promo.valid_from && today < promo.valid_from) {
    return { valid: false, reason: `Promo starts on ${formatDateDisplay(promo.valid_from)}.` };
  }
  if (promo.valid_to && today > promo.valid_to) {
    return { valid: false, reason: `Promo expired on ${formatDateDisplay(promo.valid_to)}.` };
  }
  if (Number(promo.usage_limit) > 0 && Number(promo.times_used) >= Number(promo.usage_limit)) {
    return { valid: false, reason: 'Promo usage limit reached.' };
  }
  if (promo.applies_to === 'FIRST_MONTH' && invoiceType === 'MONTHLY_CYCLE') {
    return { valid: false, reason: 'Promo applies only to First Month / Pro-Rata check-in.' };
  }
  if (promo.applies_to === 'DEPOSIT') {
    return { valid: false, reason: 'Promo applies only to Security Deposits.' };
  }
  return { valid: true };
}

export function computePromoDiscount(baseAmount, promo) {
  if (!promo) return 0;
  const base = Number(baseAmount || 0);
  const val = Number(promo.discount_value || 0);
  if (promo.discount_type === 'PERCENT') {
    return Math.min(base, Math.round((base * val) / 100));
  }
  return Math.min(base, Math.round(val));
}

export function computeInvoiceAmounts({
  baseAmount,
  addonsAmount = 0,
  discountAmount = 0,
  amountPaid = 0
}) {
  const netPayable = Math.max(
    0,
    Math.round(Number(baseAmount || 0) + Number(addonsAmount || 0) - Number(discountAmount || 0))
  );
  const paid = Number(amountPaid || 0);
  const balance = Math.max(0, netPayable - paid);
  return { netPayable, balance };
}
/*
export function resolveInvoiceStatus({ netPayable, amountPaid, dueDate, today = todayISO() }) {
  const net = Number(netPayable || 0);
  const paid = Number(amountPaid || 0);
  if (paid >= net && net >= 0) return 'PAID';
  if (paid > 0 && paid < net) return 'PARTIAL';
  if (dueDate && dueDate < today) return 'OVERDUE';
  return 'PENDING';
}
*/
/**
 * Resolves invoice status with upcoming window & grace period awareness:
 * - Paid -> PAID
 * - Partial -> PARTIAL
 * - > 6 days away -> SCHEDULED
 * - 1–6 days away -> DUE_SOON
 * - Today -> DUE_TODAY
 * - Past due date (and past graceUntilDate if set) -> OVERDUE
 */
export function resolveInvoiceStatus({
  netPayable,
  amountPaid,
  dueDate,
  graceUntilDate = null,
  today = todayISO()
}) {
  const net = Number(netPayable || 0);
  const paid = Number(amountPaid || 0);
  if (paid >= net && net >= 0) return 'PAID';
  if (paid > 0 && paid < net) return 'PARTIAL';

  if (dueDate) {
    const daysUntilDue = diffDaysExclusive(today, dueDate);
    if (daysUntilDue > 6) return 'SCHEDULED';
    if (daysUntilDue >= 1) return 'DUE_SOON';
    if (daysUntilDue === 0) return 'DUE_TODAY';
    if (graceUntilDate && today <= graceUntilDate) return 'DUE_TODAY';
    return 'OVERDUE';
  }
  return 'SCHEDULED';
}
export function buildDailyStayFormula({ checkInDate, checkOutDate, numberOfDays, dailyRate }) {
  const total = Math.round(Number(numberOfDays) * Number(dailyRate));
  return `Daily Stay (${formatShortDate(checkInDate)} – ${formatShortDate(
    checkOutDate
  )}: ${numberOfDays} ${numberOfDays === 1 ? 'day' : 'days'} @ ${formatINR(
    dailyRate
  )}/day) = ${formatINR(total)}`;
}

/**
 * Computes any missing recurring monthly cycle invoices for an active monthly stay
 * up to a lookahead horizon (default 7 days ahead of today).
 * Uses deterministicUUID(stay_id + period_start) to prevent cross-device duplicates.
 */
export function buildMissingMonthlyCycleInvoices({
  stay,
  existingInvoices,
  divisorMode = 'STANDARD_30',
  horizonDate = addDaysISO(todayISO(), 7)
}) {
  if (!stay || stay.stay_type !== 'MONTHLY' || stay.status !== 'ACTIVE') {
    return [];
  }

  const stayInvoices = existingInvoices
    .filter((inv) => inv.stay_id === stay.id && !inv.deleted_at && inv.status !== 'VOID')
    .sort((a, b) => a.period_start.localeCompare(b.period_start));

  const existingPeriodStarts = new Set(stayInvoices.map((inv) => inv.period_start));
  const newInvoices = [];

  // Determine where the next cycle starts after the latest invoice (or from check_in_date)
  let nextStart;
  if (stayInvoices.length > 0) {
    const lastInv = stayInvoices[stayInvoices.length - 1];
    nextStart = addDaysISO(lastInv.period_end, 1);
  } else {
    nextStart = stay.check_in_date;
  }

  const effectiveCycleDay =
    Number(stay.billing_cycle_day) === 0
      ? Number(stay.check_in_date.slice(8, 10))
      : Number(stay.billing_cycle_day);

  let guard = 0;
  while (nextStart <= horizonDate && guard < 12) {
    guard += 1;
    const periodEnd = computeCycleEnd(nextStart, effectiveCycleDay);
    const totalDays = diffDaysInclusive(nextStart, periodEnd);

    if (!existingPeriodStarts.has(nextStart)) {
      const calc = calculateProRataRent({
        monthlyRent: stay.monthly_rent,
        periodStart: nextStart,
        periodEnd,
        divisorMode,
        isMidCycle: false
      });

      const status = resolveInvoiceStatus({
        netPayable: calc.amount,
        amountPaid: 0,
        dueDate: nextStart
      });

      newInvoices.push({
        id: deterministicUUID(`invoice:${stay.id}:${nextStart}`),
        stay_id: stay.id,
        tenant_id: stay.tenant_id,
        unit_id: stay.unit_id,
        bed_id: stay.bed_id,
        invoice_type: 'MONTHLY_CYCLE',
        period_start: nextStart,
        period_end: periodEnd,
        due_date: nextStart,
        total_days: totalDays,
        base_monthly_rent: Number(stay.monthly_rent),
        daily_rate_used: calc.dailyRateUsed,
        divisor_mode: divisorMode,
        divisor_days: calc.divisorDays,
        base_amount: calc.amount,
        addons_amount: 0,
        addons_description: '',
        promo_id: null,
        promo_code: null,
        discount_amount: 0,
        net_payable: calc.amount,
        amount_paid: 0,
        status,
        formula_breakdown: calc.formulaBreakdown,
        is_prorata_overridden: 0,
        override_reason: ''
      });
    }

    nextStart = computeNextCycleStart(nextStart, effectiveCycleDay);
  }

  return newInvoices;
}