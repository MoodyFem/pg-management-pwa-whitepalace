import {
  addDaysISO,
  daysInMonth,
  diffDaysInclusive,
  formatINR,
  formatShortDate,
  parseISODate,
  toISODate
} from './formatters.js';

/**
 * Computes the next recurring cycle start date strictly AFTER checkInISO
 * for a given billingCycleDay (1..28, or 0 for check-in anniversary).
 */
export function getFirstCycleBoundary(checkInISO, billingCycleDay) {
  const checkIn = parseISODate(checkInISO);
  if (!checkIn) throw new Error('Invalid check-in date.');

  const checkDay = checkIn.getDate();
  const cycleDay = Number(billingCycleDay || 0);

  // Anniversary billing (cycleDay === 0) or joining right on the cycle day
  if (cycleDay === 0 || checkDay === cycleDay) {
    return {
      isMidCycle: false,
      periodStart: checkInISO,
      periodEnd: computeCycleEnd(checkInISO, cycleDay === 0 ? checkDay : cycleDay),
      nextCycleStart: computeNextCycleStart(checkInISO, cycleDay === 0 ? checkDay : cycleDay)
    };
  }

  let nextYear = checkIn.getFullYear();
  let nextMonth = checkIn.getMonth();

  if (checkDay > cycleDay) {
    nextMonth += 1;
    if (nextMonth > 11) {
      nextMonth = 0;
      nextYear += 1;
    }
  }

  const maxDaysInTarget = daysInMonth(nextYear, nextMonth);
  const clampedDay = Math.min(cycleDay, maxDaysInTarget);
  const nextCycleDate = new Date(nextYear, nextMonth, clampedDay);
  const nextCycleStart = toISODate(nextCycleDate);
  const periodEnd = addDaysISO(nextCycleStart, -1);

  return {
    isMidCycle: true,
    periodStart: checkInISO,
    periodEnd,
    nextCycleStart
  };
}

export function computeNextCycleStart(periodStartISO, billingCycleDay) {
  const start = parseISODate(periodStartISO);
  const targetDay = Number(billingCycleDay || start.getDate());
  let nextYear = start.getFullYear();
  let nextMonth = start.getMonth() + 1;
  if (nextMonth > 11) {
    nextMonth = 0;
    nextYear += 1;
  }
  const clamped = Math.min(targetDay, daysInMonth(nextYear, nextMonth));
  return toISODate(new Date(nextYear, nextMonth, clamped));
}

export function computeCycleEnd(periodStartISO, billingCycleDay) {
  const nextStart = computeNextCycleStart(periodStartISO, billingCycleDay);
  return addDaysISO(nextStart, -1);
}

/**
 * Transparent Pro-Rata Rent Calculator.
 * Supports:
 *  - divisorMode: 'STANDARD_30' (monthlyRent / 30) or 'ACTUAL_DAYS' (monthlyRent / days in period's start month)
 *  - Move-in mid-cycle OR Vacate mid-cycle
 */
export function calculateProRataRent({
  monthlyRent,
  periodStart,
  periodEnd,
  divisorMode = 'STANDARD_30',
  isMidCycle = true
}) {
  const rent = Number(monthlyRent || 0);
  const start = parseISODate(periodStart);
  if (!start) throw new Error('Invalid periodStart date');

  const totalDays = diffDaysInclusive(periodStart, periodEnd);
  const actualMonthDays = daysInMonth(start.getFullYear(), start.getMonth());
  const divisorDays = divisorMode === 'ACTUAL_DAYS' ? actualMonthDays : 30;
  const dailyRateRaw = rent / divisorDays;
  const dailyRateFormatted = Number.isInteger(dailyRateRaw)
    ? formatINR(dailyRateRaw)
    : `₹${dailyRateRaw.toFixed(2)}`;

  if (!isMidCycle) {
    const formula = `Full Cycle (${formatShortDate(periodStart)} – ${formatShortDate(
      periodEnd
    )}: ${totalDays} days) = ${formatINR(rent)}`;
    return {
      isProRata: false,
      totalDays,
      divisorMode,
      divisorDays,
      dailyRateUsed: Number(dailyRateRaw.toFixed(2)),
      amount: Math.round(rent),
      formulaBreakdown: formula
    };
  }

  const computedAmount = Math.round(dailyRateRaw * totalDays);
  const formula = `Pro-Rata (${formatShortDate(periodStart)} – ${formatShortDate(
    periodEnd
  )}: ${totalDays} days @ ${dailyRateFormatted}/day [${formatINR(
    rent
  )} ÷ ${divisorDays}]) = ${formatINR(computedAmount)}`;

  return {
    isProRata: true,
    totalDays,
    divisorMode,
    divisorDays,
    dailyRateUsed: Number(dailyRateRaw.toFixed(2)),
    amount: computedAmount,
    formulaBreakdown: formula
  };
}

/**
 * Convenience helper for check-in screen preview & invoice creation
 */
export function previewCheckInMonthlyBill({
  checkInDate,
  billingCycleDay,
  monthlyRent,
  divisorMode = 'STANDARD_30'
}) {
  const boundary = getFirstCycleBoundary(checkInDate, billingCycleDay);
  const calc = calculateProRataRent({
    monthlyRent,
    periodStart: boundary.periodStart,
    periodEnd: boundary.periodEnd,
    divisorMode,
    isMidCycle: boundary.isMidCycle
  });

  return {
    ...boundary,
    ...calc,
    invoiceType: boundary.isMidCycle ? 'PRORATA_MOVEIN' : 'MONTHLY_CYCLE',
    dueDate: boundary.periodStart
  };
}

/**
 * Convenience helper for mid-cycle vacate calculation
 */
export function previewMidCycleVacateBill({
  cycleStartDate,
  vacateDate,
  monthlyRent,
  divisorMode = 'STANDARD_30'
}) {
  const calc = calculateProRataRent({
    monthlyRent,
    periodStart: cycleStartDate,
    periodEnd: vacateDate,
    divisorMode,
    isMidCycle: true
  });

  return {
    periodStart: cycleStartDate,
    periodEnd: vacateDate,
    dueDate: vacateDate,
    invoiceType: 'PRORATA_MOVEOUT',
    ...calc
  };
}