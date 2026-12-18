import { dbClient } from '../db/dbClient.js';
import { generateUUID } from '../db/uuid.js';
import {
  validateDailyStayAllocation,
  validateMonthlyCheckIn
} from '../domain/availability.js';
import {
  buildDailyStayFormula,
  computeInvoiceAmounts,
  computePromoDiscount,
  resolveInvoiceStatus,
  validatePromoForInvoice
} from '../domain/billing.js';
import { diffDaysExclusive, formatINR, todayISO } from '../domain/formatters.js';
import { previewCheckInMonthlyBill, previewMidCycleVacateBill } from '../domain/prorata.js';
import { buildInvoiceWhatsAppText } from '../domain/whatsapp.js';

function buildWhatsAppUrl(phone, message) {
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const targetPhone =
    cleanPhone.length === 10
      ? `91${cleanPhone}`
      : cleanPhone.length >= 11
      ? cleanPhone
      : '';
  const encoded = encodeURIComponent(message || '');
  return targetPhone
    ? `https://wa.me/${targetPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

/**
 * Inserts a new tenant or updates an existing tenant record in SQLite,
 * including normalized ID fields and compressed KYC soft-copy blobs.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function createOrUpdateTenant({ existingTenantId, tenantData, role }) {
  const normalizedData = {
    ...tenantData,
    id_type: tenantData.id_type || tenantData.id_proof_type || 'AADHAAR_VID',
    id_number: tenantData.id_number ?? tenantData.id_proof_number ?? '',
    id_proof_type: tenantData.id_proof_type || tenantData.id_type || 'Aadhaar',
    id_proof_number: tenantData.id_proof_number ?? tenantData.id_number ?? ''
  };

  if (existingTenantId) {
    const [updated] = await dbClient.mutate(
      { table: 'tenants', action: 'UPDATE', id: existingTenantId, patch: normalizedData },
      role
    );
    return updated;
  }

  const [created] = await dbClient.mutate(
    { table: 'tenants', action: 'INSERT', record: { id: generateUUID(), ...normalizedData } },
    role
  );
  return created;
}

/**
 * Allocates a Monthly Tenant to a free bed with transparent pro-rata billing,
 * atomic bed status update, explicit deposit balance tracking, and receipt metadata.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function allocateMonthlyTenant({
  role,
  unit,
  bed,
  tenantId = null,
  tenantData,
  checkInDate,
  billingCycleDay,
  monthlyRent,
  securityDepositExpected = 0,
  securityDepositPaidNow = 0,
  rentPaidNow = 0,
  paymentMode = 'UPI',
  transactionRef = '',
  screenshotData = '',
  divisorMode = 'STANDARD_30',
  promo = null,
  overriddenProRataAmount = null,
  overrideReason = '',
  addonsAmount = 0,
  addonsDescription = '',
  bookingId = null,
  notes = '',
  pgName = 'White Palace Executive Ladies PG',
  activeStay = null,
  reservedBookings = []
}) {
  const check = validateMonthlyCheckIn({
    activeStay,
    reservedBookings,
    convertingBookingId: bookingId
  });
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  if (promo && role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can apply promo codes.');
  }
  if (overriddenProRataAmount !== null && overriddenProRataAmount !== '' && role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can override pro-rata rent.');
  }

  const finalTenant = await createOrUpdateTenant({
    existingTenantId: tenantId,
    tenantData,
    role
  });

  const preview = previewCheckInMonthlyBill({
    checkInDate,
    billingCycleDay,
    monthlyRent,
    divisorMode
  });

  const isOverridden =
    role === 'ADMIN' &&
    overriddenProRataAmount !== null &&
    overriddenProRataAmount !== '' &&
    !Number.isNaN(Number(overriddenProRataAmount));

  const baseAmount = isOverridden ? Math.round(Number(overriddenProRataAmount)) : preview.amount;
  const formulaText = isOverridden
    ? `${preview.formulaBreakdown} [Admin Override: ₹${baseAmount}${
        overrideReason ? ` — ${overrideReason}` : ''
      }]`
    : preview.formulaBreakdown;

  let discountAmount = 0;
  let appliedPromo = null;
  if (promo && role === 'ADMIN') {
    const promoCheck = validatePromoForInvoice({
      promo,
      invoiceType: preview.invoiceType,
      today: checkInDate
    });
    if (!promoCheck.valid) {
      throw new Error(promoCheck.reason);
    }
    discountAmount = computePromoDiscount(baseAmount, promo);
    appliedPromo = promo;
  }

  const paidRent = Math.max(0, Number(rentPaidNow || 0));
  const { netPayable } = computeInvoiceAmounts({
    baseAmount,
    addonsAmount,
    discountAmount,
    amountPaid: paidRent
  });
  const invoiceStatus = resolveInvoiceStatus({
    netPayable,
    amountPaid: paidRent,
    dueDate: preview.dueDate
  });

  const stayId = generateUUID();
  const invoiceId = generateUUID();
  const depositId = generateUUID();
  const paidOn = todayISO();

  const invoiceRecord = {
    id: invoiceId,
    stay_id: stayId,
    tenant_id: finalTenant.id,
    unit_id: unit.id,
    bed_id: bed.id,
    invoice_type: preview.invoiceType,
    period_start: preview.periodStart,
    period_end: preview.periodEnd,
    due_date: preview.dueDate,
    total_days: preview.totalDays,
    base_monthly_rent: Number(monthlyRent),
    daily_rate_used: preview.dailyRateUsed,
    divisor_mode: preview.divisorMode,
    divisor_days: preview.divisorDays,
    base_amount: baseAmount,
    addons_amount: Number(addonsAmount || 0),
    addons_description: addonsDescription || '',
    promo_id: appliedPromo ? appliedPromo.id : null,
    promo_code: appliedPromo ? appliedPromo.code : null,
    discount_amount: discountAmount,
    net_payable: netPayable,
    amount_paid: paidRent,
    status: invoiceStatus,
    formula_breakdown: formulaText,
    is_prorata_overridden: isOverridden ? 1 : 0,
    override_reason: isOverridden ? overrideReason : ''
  };

  const mutations = [
    {
      table: 'stays',
      action: 'INSERT',
      record: {
        id: stayId,
        tenant_id: finalTenant.id,
        booking_id: bookingId,
        building_id: unit.building_id,
        floor_id: unit.floor_id,
        unit_id: unit.id,
        bed_id: bed.id,
        stay_type: 'MONTHLY',
        status: 'ACTIVE',
        check_in_date: checkInDate,
        expected_checkout_date: null,
        actual_checkout_date: null,
        billing_cycle_day: Number(billingCycleDay),
        prorata_divisor_mode: divisorMode || 'STANDARD_30',
        grace_until_date: null,
        grace_notes: '',
        monthly_rent: Number(monthlyRent),
        daily_rate: 0,
        number_of_days: 0,
        security_deposit_expected: Number(securityDepositExpected || 0),
        notes
      }
    },
    {
      table: 'beds',
      action: 'UPDATE',
      id: bed.id,
      patch: { status: 'MONTHLY' }
    },
    {
      table: 'invoices',
      action: 'INSERT',
      record: invoiceRecord
    }
  ];

  if (appliedPromo) {
    mutations.push({
      table: 'promos',
      action: 'UPDATE',
      id: appliedPromo.id,
      patch: { times_used: Number(appliedPromo.times_used || 0) + 1 }
    });
  }

  const depExpected = Math.max(0, Number(securityDepositExpected || 0));
  const depPaid = Math.max(0, Number(securityDepositPaidNow || 0));
  const depositBalance = Math.max(0, depExpected - depPaid);
  let depositRecord = null;

  if (depExpected > 0 || depPaid > 0) {
    depositRecord = {
      id: depositId,
      stay_id: stayId,
      tenant_id: finalTenant.id,
      deposit_type: 'SECURITY_DEPOSIT',
      expected_amount: depExpected,
      paid_amount: depPaid,
      deduction_amount: 0,
      deduction_reason: '',
      refunded_amount: 0,
      refund_status: 'HELD',
      refund_approved_by_admin: 0,
      refund_date: null,
      refund_mode: '',
      refund_reference: '',
      notes: depositBalance > 0 ? `Deposit Pending: ${formatINR(depositBalance)}` : 'Deposit Paid in Full'
    };
    mutations.push({
      table: 'deposits',
      action: 'INSERT',
      record: depositRecord
    });
  }

  if (paidRent > 0) {
    mutations.push({
      table: 'payments',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        tenant_id: finalTenant.id,
        stay_id: stayId,
        invoice_id: invoiceId,
        deposit_id: null,
        booking_id: bookingId,
        payment_category: 'RENT',
        amount: paidRent,
        payment_mode: paymentMode,
        transaction_ref: transactionRef,
        payment_date: paidOn,
        paid_on: paidOn,
        screenshot_data: screenshotData,
        recorded_by_role: role,
        notes: 'Initial rent payment at check-in'
      }
    });
  }

  if (depPaid > 0) {
    mutations.push({
      table: 'payments',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        tenant_id: finalTenant.id,
        stay_id: stayId,
        invoice_id: null,
        deposit_id: depositId,
        booking_id: bookingId,
        payment_category: 'DEPOSIT',
        amount: depPaid,
        payment_mode: paymentMode,
        transaction_ref: transactionRef,
        payment_date: paidOn,
        paid_on: paidOn,
        screenshot_data: screenshotData,
        recorded_by_role: role,
        notes: 'Security deposit collected at check-in'
      }
    });
  }

  if (bookingId) {
    mutations.push({
      table: 'bookings',
      action: 'UPDATE',
      id: bookingId,
      patch: { status: 'CONVERTED', converted_stay_id: stayId }
    });
  }

  await dbClient.mutate(mutations, role);

  const receiptText = buildInvoiceWhatsAppText({
    pgName,
    tenantName: finalTenant.full_name,
    roomLabel: unit.name,
    bedLabel: bed.bed_label,
    invoice: invoiceRecord,
    deposit: depositRecord
  });

  return {
    stayId,
    invoiceId,
    tenantId: finalTenant.id,
    depositExpected: depExpected,
    depositPaid: depPaid,
    depositBalance,
    receiptText,
    whatsappUrl: buildWhatsAppUrl(finalTenant.phone, receiptText)
  };
}

/**
 * Allocates a Daily / Short-Stay Guest to a currently free bed, atomically updating bed status.
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function allocateDailyStay({
  role,
  unit,
  bed,
  tenantId = null,
  tenantData,
  checkInDate,
  expectedCheckoutDate,
  dailyRate,
  dailyRateMin = 300,
  dailyRateMax = 500,
  keyDepositExpected = 0,
  keyDepositPaidNow = 0,
  rentPaidNow = 0,
  paymentMode = 'UPI',
  transactionRef = '',
  screenshotData = '',
  bookingId = null,
  notes = '',
  pgName = 'White Palace Executive Ladies PG',
  activeStay = null,
  reservedBookings = []
}) {
  const rate = Number(dailyRate);
  if (role !== 'ADMIN' && (rate < dailyRateMin || rate > dailyRateMax)) {
    throw new Error(
      `Daily rate ₹${rate} must be within Admin-configured range (₹${dailyRateMin}–₹${dailyRateMax}).`
    );
  }

  const check = validateDailyStayAllocation({
    checkInDate,
    checkOutDate: expectedCheckoutDate,
    activeStay,
    reservedBookings: reservedBookings.filter((b) => b.id !== bookingId)
  });
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const numberOfDays = diffDaysExclusive(checkInDate, expectedCheckoutDate);
  if (numberOfDays < 1) {
    throw new Error('Daily stay must be at least 1 day.');
  }

  const finalTenant = await createOrUpdateTenant({
    existingTenantId: tenantId,
    tenantData,
    role
  });

  const totalAmount = Math.round(numberOfDays * rate);
  const formula = buildDailyStayFormula({
    checkInDate,
    checkOutDate: expectedCheckoutDate,
    numberOfDays,
    dailyRate: rate
  });

  const paidRent = Math.max(0, Number(rentPaidNow || 0));
  const status = resolveInvoiceStatus({
    netPayable: totalAmount,
    amountPaid: paidRent,
    dueDate: checkInDate
  });

  const stayId = generateUUID();
  const invoiceId = generateUUID();
  const depositId = generateUUID();
  const paidOn = todayISO();

  const invoiceRecord = {
    id: invoiceId,
    stay_id: stayId,
    tenant_id: finalTenant.id,
    unit_id: unit.id,
    bed_id: bed.id,
    invoice_type: 'DAILY_STAY',
    period_start: checkInDate,
    period_end: expectedCheckoutDate,
    due_date: checkInDate,
    total_days: numberOfDays,
    base_monthly_rent: 0,
    daily_rate_used: rate,
    divisor_mode: 'DAILY',
    divisor_days: 1,
    base_amount: totalAmount,
    addons_amount: 0,
    addons_description: '',
    promo_id: null,
    promo_code: null,
    discount_amount: 0,
    net_payable: totalAmount,
    amount_paid: paidRent,
    status,
    formula_breakdown: formula,
    is_prorata_overridden: 0,
    override_reason: ''
  };

  const mutations = [
    {
      table: 'stays',
      action: 'INSERT',
      record: {
        id: stayId,
        tenant_id: finalTenant.id,
        booking_id: bookingId,
        building_id: unit.building_id,
        floor_id: unit.floor_id,
        unit_id: unit.id,
        bed_id: bed.id,
        stay_type: 'DAILY',
        status: 'ACTIVE',
        check_in_date: checkInDate,
        expected_checkout_date: expectedCheckoutDate,
        actual_checkout_date: null,
        billing_cycle_day: 0,
        prorata_divisor_mode: 'STANDARD_30',
        grace_until_date: null,
        grace_notes: '',
        monthly_rent: 0,
        daily_rate: rate,
        number_of_days: numberOfDays,
        security_deposit_expected: Number(keyDepositExpected || 0),
        notes
      }
    },
    {
      table: 'beds',
      action: 'UPDATE',
      id: bed.id,
      patch: { status: 'DAILY' }
    },
    {
      table: 'invoices',
      action: 'INSERT',
      record: invoiceRecord
    }
  ];

  const depExpected = Math.max(0, Number(keyDepositExpected || 0));
  const depPaid = Math.max(0, Number(keyDepositPaidNow || 0));
  const depositBalance = Math.max(0, depExpected - depPaid);
  let depositRecord = null;

  if (depExpected > 0 || depPaid > 0) {
    depositRecord = {
      id: depositId,
      stay_id: stayId,
      tenant_id: finalTenant.id,
      deposit_type: 'DAILY_KEY_DEPOSIT',
      expected_amount: depExpected,
      paid_amount: depPaid,
      deduction_amount: 0,
      deduction_reason: '',
      refunded_amount: 0,
      refund_status: 'HELD',
      refund_approved_by_admin: 0,
      refund_date: null,
      refund_mode: '',
      refund_reference: '',
      notes: 'Key / Linen refundable deposit'
    };
    mutations.push({
      table: 'deposits',
      action: 'INSERT',
      record: depositRecord
    });
  }

  if (paidRent > 0) {
    mutations.push({
      table: 'payments',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        tenant_id: finalTenant.id,
        stay_id: stayId,
        invoice_id: invoiceId,
        deposit_id: null,
        booking_id: bookingId,
        payment_category: 'DAILY_STAY',
        amount: paidRent,
        payment_mode: paymentMode,
        transaction_ref: transactionRef,
        payment_date: paidOn,
        paid_on: paidOn,
        screenshot_data: screenshotData,
        recorded_by_role: role,
        notes: 'Daily stay payment at check-in'
      }
    });
  }

  if (depPaid > 0) {
    mutations.push({
      table: 'payments',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        tenant_id: finalTenant.id,
        stay_id: stayId,
        invoice_id: null,
        deposit_id: depositId,
        booking_id: bookingId,
        payment_category: 'DEPOSIT',
        amount: depPaid,
        payment_mode: paymentMode,
        transaction_ref: transactionRef,
        payment_date: paidOn,
        paid_on: paidOn,
        screenshot_data: screenshotData,
        recorded_by_role: role,
        notes: 'Key/Linen deposit at daily check-in'
      }
    });
  }

  if (bookingId) {
    mutations.push({
      table: 'bookings',
      action: 'UPDATE',
      id: bookingId,
      patch: { status: 'CONVERTED', converted_stay_id: stayId }
    });
  }

  await dbClient.mutate(mutations, role);

  const receiptText = buildInvoiceWhatsAppText({
    pgName,
    tenantName: finalTenant.full_name,
    roomLabel: unit.name,
    bedLabel: bed.bed_label,
    invoice: invoiceRecord,
    deposit: depositRecord
  });

  return {
    stayId,
    invoiceId,
    tenantId: finalTenant.id,
    depositExpected: depExpected,
    depositPaid: depPaid,
    depositBalance,
    receiptText,
    whatsappUrl: buildWhatsAppUrl(finalTenant.phone, receiptText)
  };
}

/**
 * Extends an active Daily Stay's checkout date after verifying no clash with Advance Bookings.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function extendDailyStay({
  role,
  stay,
  dailyInvoice,
  newCheckoutDate,
  reservedBookings = []
}) {
  if (!stay || stay.stay_type !== 'DAILY' || stay.status !== 'ACTIVE') {
    throw new Error('Only active Daily Stays can be extended.');
  }

  const check = validateDailyStayAllocation({
    checkInDate: stay.check_in_date,
    checkOutDate: newCheckoutDate,
    activeStay: null,
    reservedBookings
  });
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const totalDays = diffDaysExclusive(stay.check_in_date, newCheckoutDate);
  if (totalDays <= Number(stay.number_of_days)) {
    throw new Error('New checkout date must be later than current checkout date.');
  }

  const baseAmount = Math.round(totalDays * Number(stay.daily_rate));
  const formula = buildDailyStayFormula({
    checkInDate: stay.check_in_date,
    checkOutDate: newCheckoutDate,
    numberOfDays: totalDays,
    dailyRate: stay.daily_rate
  });

  const mutations = [
    {
      table: 'stays',
      action: 'UPDATE',
      id: stay.id,
      patch: { expected_checkout_date: newCheckoutDate, number_of_days: totalDays }
    }
  ];

  if (dailyInvoice) {
    const { netPayable } = computeInvoiceAmounts({
      baseAmount,
      addonsAmount: dailyInvoice.addons_amount,
      discountAmount: dailyInvoice.discount_amount,
      amountPaid: dailyInvoice.amount_paid
    });
    const status = resolveInvoiceStatus({
      netPayable,
      amountPaid: dailyInvoice.amount_paid,
      dueDate: dailyInvoice.due_date,
      graceUntilDate: stay.grace_until_date
    });
    mutations.push({
      table: 'invoices',
      action: 'UPDATE',
      id: dailyInvoice.id,
      patch: {
        period_end: newCheckoutDate,
        total_days: totalDays,
        base_amount: baseAmount,
        net_payable: netPayable,
        status,
        formula_breakdown: formula
      }
    });
  }

  await dbClient.mutate(mutations, role);
}

/**
 * Admin-only: Marks an active Daily Stay as vacated/evicted, frees the bed,
 * inserts a 6-month vacate_logs entry, and optionally scrubs KYC image blobs.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function checkoutDailyStay({
  role,
  stay,
  bed,
  unit = null,
  tenant = null,
  checkoutDate = todayISO(),
  exitType = 'VACATED',
  exitReason = '',
  refundedAmount = 0,
  scrubKycBlobs = true
}) {
  if (role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can mark a bed vacant.');
  }

  const normalizedExit = exitType === 'EVICTED' ? 'EVICTED' : 'VACATED';

  const mutations = [
    {
      table: 'stays',
      action: 'UPDATE',
      id: stay.id,
      patch: {
        status: 'VACATED',
        actual_checkout_date: checkoutDate,
        grace_until_date: null
      }
    },
    {
      table: 'vacate_logs',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        tenant_name: tenant?.full_name || stay.tenant_name || 'Guest',
        phone: tenant?.phone || stay.tenant_phone || '',
        unit_name: unit?.name || '',
        bed_label: bed?.bed_label || '',
        check_in_date: stay.check_in_date,
        vacated_date: checkoutDate,
        exit_type: normalizedExit,
        reason: exitReason.trim(),
        deposit_refunded: Number(refundedAmount || 0)
      }
    }
  ];

  const targetBedId = bed?.id || stay.bed_id;
  if (targetBedId) {
    mutations.push({
      table: 'beds',
      action: 'UPDATE',
      id: targetBedId,
      patch: { status: 'FREE' }
    });
  }

  if (scrubKycBlobs && stay.tenant_id) {
    mutations.push({
      table: 'tenants',
      action: 'UPDATE',
      id: stay.tenant_id,
      patch: {
        photo_data: '',
        id_front_data: '',
        id_back_data: '',
        reg_form_data: ''
      }
    });
  }

  await dbClient.mutate(mutations, role);
}

/**
 * Seamlessly transitions an active Daily Stay guest into a Monthly Tenant on the same bed.
 * @param {object} params
 * @returns {Promise<{newStayId: string, invoiceId: string, depositBalance: number}>}
 */
export async function convertDailyGuestToMonthly({
  role,
  dailyStay,
  unit,
  bed,
  conversionDate,
  billingCycleDay,
  monthlyRent,
  securityDepositExpected = 0,
  securityDepositPaidNow = 0,
  divisorMode = 'STANDARD_30',
  reservedBookings = []
}) {
  const check = validateMonthlyCheckIn({ activeStay: null, reservedBookings });
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const preview = previewCheckInMonthlyBill({
    checkInDate: conversionDate,
    billingCycleDay,
    monthlyRent,
    divisorMode
  });

  const newStayId = generateUUID();
  const invoiceId = generateUUID();
  const depExpected = Math.max(0, Number(securityDepositExpected || 0));
  const depPaid = Math.max(0, Number(securityDepositPaidNow || 0));
  const depositBalance = Math.max(0, depExpected - depPaid);

  const mutations = [
    {
      table: 'stays',
      action: 'UPDATE',
      id: dailyStay.id,
      patch: { status: 'CONVERTED', actual_checkout_date: conversionDate, grace_until_date: null }
    },
    {
      table: 'stays',
      action: 'INSERT',
      record: {
        id: newStayId,
        tenant_id: dailyStay.tenant_id,
        booking_id: null,
        building_id: unit.building_id,
        floor_id: unit.floor_id,
        unit_id: unit.id,
        bed_id: bed.id,
        stay_type: 'MONTHLY',
        status: 'ACTIVE',
        check_in_date: conversionDate,
        expected_checkout_date: null,
        actual_checkout_date: null,
        billing_cycle_day: Number(billingCycleDay),
        prorata_divisor_mode: divisorMode || 'STANDARD_30',
        grace_until_date: null,
        grace_notes: '',
        monthly_rent: Number(monthlyRent),
        daily_rate: 0,
        number_of_days: 0,
        security_deposit_expected: depExpected,
        notes: `Converted from Daily Stay (${dailyStay.check_in_date})`
      }
    },
    {
      table: 'beds',
      action: 'UPDATE',
      id: bed.id,
      patch: { status: 'MONTHLY' }
    },
    {
      table: 'invoices',
      action: 'INSERT',
      record: {
        id: invoiceId,
        stay_id: newStayId,
        tenant_id: dailyStay.tenant_id,
        unit_id: unit.id,
        bed_id: bed.id,
        invoice_type: preview.invoiceType,
        period_start: preview.periodStart,
        period_end: preview.periodEnd,
        due_date: preview.dueDate,
        total_days: preview.totalDays,
        base_monthly_rent: Number(monthlyRent),
        daily_rate_used: preview.dailyRateUsed,
        divisor_mode: preview.divisorMode,
        divisor_days: preview.divisorDays,
        base_amount: preview.amount,
        addons_amount: 0,
        addons_description: '',
        promo_id: null,
        promo_code: null,
        discount_amount: 0,
        net_payable: preview.amount,
        amount_paid: 0,
        status: resolveInvoiceStatus({
          netPayable: preview.amount,
          amountPaid: 0,
          dueDate: preview.dueDate
        }),
        formula_breakdown: preview.formulaBreakdown,
        is_prorata_overridden: 0,
        override_reason: ''
      }
    }
  ];

  if (depExpected > 0 || depPaid > 0) {
    mutations.push({
      table: 'deposits',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        stay_id: newStayId,
        tenant_id: dailyStay.tenant_id,
        deposit_type: 'SECURITY_DEPOSIT',
        expected_amount: depExpected,
        paid_amount: depPaid,
        deduction_amount: 0,
        deduction_reason: '',
        refunded_amount: 0,
        refund_status: 'HELD',
        refund_approved_by_admin: 0,
        refund_date: null,
        refund_mode: '',
        refund_reference: '',
        notes: 'Security deposit on conversion from Daily Stay'
      }
    });
  }

  await dbClient.mutate(mutations, role);
  return { newStayId, invoiceId, depositBalance };
}

/**
 * Admin-only: Vacates or evicts an active Monthly Stay, frees the bed, logs to vacate_logs,
 * scrubs KYC image blobs, and optionally applies mid-cycle pro-rata adjustment.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function vacateMonthlyStay({
  role,
  stay,
  vacateDate,
  latestInvoice,
  deposit,
  tenant = null,
  unit = null,
  bed = null,
  exitType = 'VACATED',
  exitReason = '',
  refundedAmount = 0,
  scrubKycBlobs = true,
  divisorMode = 'STANDARD_30',
  deductionAmount = 0,
  deductionReason = '',
  createMidCycleProrata = false
}) {
  if (role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can vacate or mark a bed vacant.');
  }

  const normalizedExit = exitType === 'EVICTED' ? 'EVICTED' : 'VACATED';

  const mutations = [
    {
      table: 'stays',
      action: 'UPDATE',
      id: stay.id,
      patch: {
        status: 'VACATED',
        actual_checkout_date: vacateDate,
        grace_until_date: null
      }
    },
    {
      table: 'beds',
      action: 'UPDATE',
      id: stay.bed_id,
      patch: { status: 'FREE' }
    },
    {
      table: 'vacate_logs',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        tenant_name: tenant?.full_name || stay.tenant_name || 'Resident',
        phone: tenant?.phone || stay.tenant_phone || '',
        unit_name: unit?.name || '',
        bed_label: bed?.bed_label || '',
        check_in_date: stay.check_in_date,
        vacated_date: vacateDate,
        exit_type: normalizedExit,
        reason: exitReason.trim(),
        deposit_refunded: Number(refundedAmount || 0)
      }
    }
  ];

  if (scrubKycBlobs && stay.tenant_id) {
    mutations.push({
      table: 'tenants',
      action: 'UPDATE',
      id: stay.tenant_id,
      patch: {
        photo_data: '',
        id_front_data: '',
        id_back_data: '',
        reg_form_data: ''
      }
    });
  }

  if (
    createMidCycleProrata &&
    latestInvoice &&
    vacateDate >= latestInvoice.period_start &&
    vacateDate < latestInvoice.period_end
  ) {
    const calc = previewMidCycleVacateBill({
      cycleStartDate: latestInvoice.period_start,
      vacateDate,
      monthlyRent: stay.monthly_rent,
      divisorMode
    });
    const { netPayable } = computeInvoiceAmounts({
      baseAmount: calc.amount,
      addonsAmount: latestInvoice.addons_amount,
      discountAmount: latestInvoice.discount_amount,
      amountPaid: latestInvoice.amount_paid
    });
    mutations.push({
      table: 'invoices',
      action: 'UPDATE',
      id: latestInvoice.id,
      patch: {
        invoice_type: 'PRORATA_MOVEOUT',
        period_end: vacateDate,
        total_days: calc.totalDays,
        daily_rate_used: calc.dailyRateUsed,
        divisor_mode: calc.divisorMode,
        divisor_days: calc.divisorDays,
        base_amount: calc.amount,
        net_payable: netPayable,
        status: resolveInvoiceStatus({
          netPayable,
          amountPaid: latestInvoice.amount_paid,
          dueDate: latestInvoice.due_date
        }),
        formula_breakdown: calc.formulaBreakdown
      }
    });
  }

  if (deposit && deposit.refund_status === 'HELD') {
    mutations.push({
      table: 'deposits',
      action: 'UPDATE',
      id: deposit.id,
      patch: {
        deduction_amount: Number(deductionAmount || 0),
        deduction_reason: deductionReason || '',
        refund_status: 'PENDING_REFUND'
      }
    });
  }

  await dbClient.mutate(mutations, role);
}

/**
 * Admin-only: Clears a tenant's KYC image blobs after backup export.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function scrubTenantKycBlobs({ role, tenantId }) {
  if (role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can scrub tenant KYC blobs.');
  }
  await dbClient.mutate(
    [
      {
        table: 'tenants',
        action: 'UPDATE',
        id: tenantId,
        patch: {
          photo_data: '',
          id_front_data: '',
          id_back_data: '',
          reg_form_data: ''
        }
      }
    ],
    role
  );
}

/**
 * Admin-only: Updates a single tenant stay's monthly rent, billing cycle day,
 * pro-rata divisor mode, and expected security deposit without affecting any other tenant or room.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function updateTenantStayTerms({
  role,
  stay,
  monthlyRent,
  billingCycleDay,
  prorataDivisorMode,
  securityDepositExpected,
  deposit = null
}) {
  if (role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can edit a resident’s rent or billing cycle.');
  }

  const mutations = [
    {
      table: 'stays',
      action: 'UPDATE',
      id: stay.id,
      patch: {
        monthly_rent: Number(monthlyRent),
        billing_cycle_day: Number(billingCycleDay),
        prorata_divisor_mode: prorataDivisorMode,
        security_deposit_expected: Number(securityDepositExpected || 0)
      }
    }
  ];

  if (deposit) {
    mutations.push({
      table: 'deposits',
      action: 'UPDATE',
      id: deposit.id,
      patch: { expected_amount: Number(securityDepositExpected || 0) }
    });
  } else if (Number(securityDepositExpected || 0) > 0) {
    mutations.push({
      table: 'deposits',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        stay_id: stay.id,
        tenant_id: stay.tenant_id,
        deposit_type: 'SECURITY_DEPOSIT',
        expected_amount: Number(securityDepositExpected),
        paid_amount: 0,
        deduction_amount: 0,
        deduction_reason: '',
        refunded_amount: 0,
        refund_status: 'HELD',
        refund_approved_by_admin: 0,
        refund_date: null,
        refund_mode: '',
        refund_reference: '',
        notes: 'Added via stay terms update'
      }
    });
  }

  await dbClient.mutate(mutations, role);
}

/**
 * Admin-only: Sets or clears a grace period before vacating an active stay,
 * keeping the bed status as GRACE_PERIOD while active.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function setStayGracePeriodAdmin({
  role,
  stay,
  graceUntilDate,
  graceNotes = ''
}) {
  if (role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can set or extend a grace period.');
  }

  const hasGrace = Boolean(graceUntilDate);
  const nextBedStatus = hasGrace
    ? 'GRACE_PERIOD'
    : stay.stay_type === 'DAILY'
    ? 'DAILY'
    : 'MONTHLY';

  await dbClient.mutate(
    [
      {
        table: 'stays',
        action: 'UPDATE',
        id: stay.id,
        patch: {
          grace_until_date: hasGrace ? graceUntilDate : null,
          grace_notes: graceNotes.trim()
        }
      },
      {
        table: 'beds',
        action: 'UPDATE',
        id: stay.bed_id,
        patch: { status: nextBedStatus }
      }
    ],
    role
  );
}

/**
 * Admin-only: Soft-deletes a stay along with its linked invoices, deposits, and payments,
 * and resets the bed status back to FREE.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function softDeleteStayCascadeAdmin({ role, stay }) {
  if (role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can delete stay records.');
  }

  const [stayInvoices, stayDeposits, stayPayments] = await Promise.all([
    dbClient.query('SELECT id FROM invoices WHERE stay_id = ? AND deleted_at IS NULL', [stay.id]),
    dbClient.query('SELECT id FROM deposits WHERE stay_id = ? AND deleted_at IS NULL', [stay.id]),
    dbClient.query('SELECT id FROM payments WHERE stay_id = ? AND deleted_at IS NULL', [stay.id])
  ]);

  const mutations = [
    { table: 'stays', action: 'SOFT_DELETE', id: stay.id },
    { table: 'beds', action: 'UPDATE', id: stay.bed_id, patch: { status: 'FREE' } },
    ...stayInvoices.map((r) => ({ table: 'invoices', action: 'SOFT_DELETE', id: r.id })),
    ...stayDeposits.map((r) => ({ table: 'deposits', action: 'SOFT_DELETE', id: r.id })),
    ...stayPayments.map((r) => ({ table: 'payments', action: 'SOFT_DELETE', id: r.id }))
  ];

  await dbClient.mutate(mutations, role);
}