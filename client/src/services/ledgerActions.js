import { dbClient } from '../db/dbClient.js';
import { generateUUID } from '../db/uuid.js';
import {
  validateAdvanceBooking,
  validateSharingCapacityChange
} from '../domain/availability.js';
import {
  computeInvoiceAmounts,
  computePromoDiscount,
  resolveInvoiceStatus,
  validatePromoForInvoice
} from '../domain/billing.js';
import { formatINR, formatShortDate, todayISO } from '../domain/formatters.js';
import {
  buildDepositWhatsAppText,
  buildInvoiceWhatsAppText,
  buildPaidConfirmationWhatsAppText
} from '../domain/whatsapp.js';
import { createOrUpdateTenant } from './stayActions.js';

function assertAdmin(role, actionName) {
  if (role !== 'ADMIN') {
    throw new Error(`RBAC Denied: Only Super Admin can ${actionName}.`);
  }
}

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
 * Reserves a bed for a future Monthly or Daily Advance Booking, atomically updating bed status
 * and logging any token payment.
 * @param {object} params
 * @returns {Promise<{bookingId: string, tenantId: string}>}
 */
export async function createAdvanceBooking({
  role,
  unit,
  bed,
  tenantId = null,
  tenantData,
  bookingType,
  expectedCheckinDate,
  expectedCheckoutDate = null,
  agreedMonthlyRent = 0,
  agreedDailyRate = 400,
  agreedDeposit = 0,
  advanceTokenAmount = 0,
  advancePaymentMode = 'UPI',
  advanceReference = '',
  screenshotData = '',
  billingCycleDay = 1,
  notes = '',
  activeStay = null,
  reservedBookings = [],
  dailyRateMin = 300,
  dailyRateMax = 500
}) {
  if (bookingType === 'DAILY' && role !== 'ADMIN') {
    const rate = Number(agreedDailyRate);
    if (rate < dailyRateMin || rate > dailyRateMax) {
      throw new Error(`Daily rate must be between ₹${dailyRateMin} and ₹${dailyRateMax}.`);
    }
  }

  const check = validateAdvanceBooking({
    bookingType,
    expectedCheckIn: expectedCheckinDate,
    expectedCheckOut: expectedCheckoutDate,
    activeStay,
    reservedBookings
  });
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const finalTenant = await createOrUpdateTenant({
    existingTenantId: tenantId,
    tenantData,
    role
  });

  const bookingId = generateUUID();
  const token = Math.max(0, Number(advanceTokenAmount || 0));
  const nextBedStatus = activeStay
    ? activeStay.stay_type === 'DAILY'
      ? 'DAILY'
      : 'MONTHLY'
    : 'RESERVED';
  const paidOn = todayISO();

  const mutations = [
    {
      table: 'bookings',
      action: 'INSERT',
      record: {
        id: bookingId,
        tenant_id: finalTenant.id,
        building_id: unit.building_id,
        floor_id: unit.floor_id,
        unit_id: unit.id,
        bed_id: bed.id,
        booking_type: bookingType,
        status: 'RESERVED',
        requested_sharing: Number(unit.sharing_capacity || 2),
        expected_checkin_date: expectedCheckinDate,
        expected_checkout_date: bookingType === 'DAILY' ? expectedCheckoutDate : null,
        agreed_monthly_rent: Number(agreedMonthlyRent || 0),
        agreed_daily_rate: Number(agreedDailyRate || 400),
        agreed_deposit: Number(agreedDeposit || 0),
        advance_token_amount: token,
        advance_payment_mode: advancePaymentMode,
        advance_reference: advanceReference,
        billing_cycle_day: Number(billingCycleDay),
        notes,
        converted_stay_id: null
      }
    },
    {
      table: 'beds',
      action: 'UPDATE',
      id: bed.id,
      patch: { status: nextBedStatus }
    }
  ];

  if (token > 0) {
    mutations.push({
      table: 'payments',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        tenant_id: finalTenant.id,
        stay_id: null,
        invoice_id: null,
        deposit_id: null,
        booking_id: bookingId,
        payment_category: 'ADVANCE_TOKEN',
        amount: token,
        payment_mode: advancePaymentMode,
        transaction_ref: advanceReference,
        payment_date: paidOn,
        paid_on: paidOn,
        screenshot_data: screenshotData,
        recorded_by_role: role,
        notes: 'Advance booking token'
      }
    });
  }

  await dbClient.mutate(mutations, role);
  return { bookingId, tenantId: finalTenant.id };
}

/**
 * Cancels a reserved Advance Booking (writing CANCELLED, never hard-deleting)
 * and atomically frees the bed if no active stay is occupying it.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function cancelAdvanceBooking({ role, booking, hasActiveStay = false }) {
  const mutations = [
    { table: 'bookings', action: 'UPDATE', id: booking.id, patch: { status: 'CANCELLED' } }
  ];

  if (!hasActiveStay && booking.bed_id) {
    mutations.push({
      table: 'beds',
      action: 'UPDATE',
      id: booking.bed_id,
      patch: { status: 'FREE' }
    });
  }

  await dbClient.mutate(mutations, role);
}

/**
 * Records a partial or full payment against an invoice and returns explicit WhatsApp receipt data.
 * Never calls window.open directly; UI renders a one-tap "Send WhatsApp" button.
 * @param {object} params
 * @returns {Promise<{newPaid: number, newStatus: string, netPayable: number, receiptText: string, whatsappUrl: string}>}
 */
export async function logInvoicePayment({
  role,
  invoice,
  stay,
  amount,
  paymentMode,
  transactionRef = '',
  screenshotData = '',
  paymentDate = todayISO(),
  paidOn = null,
  pgName = 'White Palace Executive Ladies PG',
  notes = ''
}) {
  const payAmt = Number(amount || 0);
  if (payAmt <= 0) {
    throw new Error('Payment amount must be greater than ₹0.');
  }

  const effectivePaidOn = paidOn || paymentDate || todayISO();
  const newPaid = Number(invoice.amount_paid || 0) + payAmt;
  const newStatus = resolveInvoiceStatus({
    netPayable: invoice.net_payable,
    amountPaid: newPaid,
    dueDate: invoice.due_date,
    graceUntilDate: stay?.grace_until_date || null
  });
  const category =
    stay?.stay_type === 'DAILY' || invoice.invoice_type === 'DAILY_STAY' ? 'DAILY_STAY' : 'RENT';

  await dbClient.mutate(
    [
      {
        table: 'invoices',
        action: 'UPDATE',
        id: invoice.id,
        patch: { amount_paid: newPaid, status: newStatus }
      },
      {
        table: 'payments',
        action: 'INSERT',
        record: {
          id: generateUUID(),
          tenant_id: invoice.tenant_id,
          stay_id: invoice.stay_id,
          invoice_id: invoice.id,
          deposit_id: null,
          booking_id: null,
          payment_category: category,
          amount: payAmt,
          payment_mode: paymentMode,
          transaction_ref: transactionRef,
          payment_date: paymentDate,
          paid_on: effectivePaidOn,
          screenshot_data: screenshotData,
          recorded_by_role: role,
          notes
        }
      }
    ],
    role
  );

  const updatedInvoice = { ...invoice, amount_paid: newPaid, status: newStatus };
  const periodLabel = `${formatShortDate(invoice.period_start)} – ${formatShortDate(
    invoice.period_end
  )}`;

  const receiptText =
    newStatus === 'PAID'
      ? buildPaidConfirmationWhatsAppText({
          pgName,
          tenantName: invoice.tenant_name,
          amountPaid: payAmt,
          roomNo: invoice.unit_number || invoice.unit_name,
          bedLabel: invoice.bed_label,
          periodLabel,
          invoiceId: invoice.id
        })
      : buildInvoiceWhatsAppText({
          pgName,
          tenantName: invoice.tenant_name,
          roomLabel: invoice.unit_name,
          bedLabel: invoice.bed_label,
          invoice: updatedInvoice,
          recentPayment: {
            amount: payAmt,
            payment_mode: paymentMode,
            payment_date: effectivePaidOn,
            transaction_ref: transactionRef
          }
        });

  return {
    newPaid,
    newStatus,
    netPayable: Number(invoice.net_payable || 0),
    receiptText,
    whatsappUrl: buildWhatsAppUrl(invoice.tenant_phone, receiptText)
  };
}

/**
 * Records an incoming security or key deposit payment and returns updated deposit balance + WhatsApp receipt.
 * @param {object} params
 * @returns {Promise<{newPaid: number, depositBalance: number, receiptText: string, whatsappUrl: string}>}
 */
export async function logDepositPayment({
  role,
  deposit,
  amount,
  paymentMode,
  transactionRef = '',
  screenshotData = '',
  paymentDate = todayISO(),
  paidOn = null,
  pgName = 'White Palace Executive Ladies PG',
  notes = ''
}) {
  const payAmt = Number(amount || 0);
  if (payAmt <= 0) {
    throw new Error('Deposit amount must be greater than ₹0.');
  }

  const effectivePaidOn = paidOn || paymentDate || todayISO();
  const newPaid = Number(deposit.paid_amount || 0) + payAmt;
  const depositBalance = Math.max(0, Number(deposit.expected_amount || 0) - newPaid);

  await dbClient.mutate(
    [
      {
        table: 'deposits',
        action: 'UPDATE',
        id: deposit.id,
        patch: {
          paid_amount: newPaid,
          notes:
            depositBalance > 0
              ? `Deposit Pending: ${formatINR(depositBalance)}`
              : 'Deposit Paid in Full'
        }
      },
      {
        table: 'payments',
        action: 'INSERT',
        record: {
          id: generateUUID(),
          tenant_id: deposit.tenant_id,
          stay_id: deposit.stay_id,
          invoice_id: null,
          deposit_id: deposit.id,
          booking_id: null,
          payment_category: 'DEPOSIT',
          amount: payAmt,
          payment_mode: paymentMode,
          transaction_ref: transactionRef,
          payment_date: paymentDate,
          paid_on: effectivePaidOn,
          screenshot_data: screenshotData,
          recorded_by_role: role,
          notes
        }
      }
    ],
    role
  );

  const updatedDeposit = { ...deposit, paid_amount: newPaid };
  const receiptText = buildDepositWhatsAppText({
    pgName,
    tenantName: deposit.tenant_name,
    roomLabel: deposit.unit_name,
    bedLabel: deposit.bed_label,
    deposit: updatedDeposit
  });

  return {
    newPaid,
    depositBalance,
    receiptText,
    whatsappUrl: buildWhatsAppUrl(deposit.tenant_phone, receiptText)
  };
}

/**
 * Admin-only: Approves deductions, issues a Security Deposit refund, and returns WhatsApp receipt metadata.
 * @param {object} params
 * @returns {Promise<{refundAmt: number, receiptText: string, whatsappUrl: string}>}
 */
export async function approveAndRefundDeposit({
  role,
  deposit,
  deductionAmount = 0,
  deductionReason = '',
  refundedAmount,
  refundMode = 'UPI',
  refundReference = '',
  refundDate = todayISO(),
  pgName = 'White Palace Executive Ladies PG'
}) {
  assertAdmin(role, 'approve or issue deposit refunds');

  const refundAmt = Math.max(0, Number(refundedAmount || 0));
  const refundStatus = refundAmt > 0 ? 'REFUNDED' : 'FORFEITED';

  const mutations = [
    {
      table: 'deposits',
      action: 'UPDATE',
      id: deposit.id,
      patch: {
        deduction_amount: Number(deductionAmount || 0),
        deduction_reason: deductionReason,
        refunded_amount: refundAmt,
        refund_status: refundStatus,
        refund_approved_by_admin: 1,
        refund_date: refundDate,
        refund_mode: refundMode,
        refund_reference: refundReference
      }
    }
  ];

  if (refundAmt > 0) {
    mutations.push({
      table: 'payments',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        tenant_id: deposit.tenant_id,
        stay_id: deposit.stay_id,
        invoice_id: null,
        deposit_id: deposit.id,
        booking_id: null,
        payment_category: 'DEPOSIT_REFUND',
        amount: refundAmt,
        payment_mode: refundMode,
        transaction_ref: refundReference,
        payment_date: refundDate,
        paid_on: refundDate,
        screenshot_data: '',
        recorded_by_role: role,
        notes: deductionReason ? `Deposit refund (${deductionReason})` : 'Deposit refund'
      }
    });
  }

  await dbClient.mutate(mutations, role);

  const receiptText = buildDepositWhatsAppText({
    pgName,
    tenantName: deposit.tenant_name,
    roomLabel: deposit.unit_name,
    bedLabel: deposit.bed_label,
    deposit: {
      ...deposit,
      deduction_amount: Number(deductionAmount || 0),
      deduction_reason: deductionReason,
      refunded_amount: refundAmt,
      refund_status: refundStatus,
      refund_date: refundDate,
      refund_mode: refundMode
    }
  });

  return {
    refundAmt,
    receiptText,
    whatsappUrl: buildWhatsAppUrl(deposit.tenant_phone, receiptText)
  };
}

/**
 * Admin-only: Adjusts invoice add-ons, applies a promo code, or overrides pro-rata rent.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function updateInvoiceAdjustmentsAdmin({
  role,
  invoice,
  addonsAmount,
  addonsDescription,
  promo = null,
  manualBaseAmount = null,
  overrideReason = ''
}) {
  assertAdmin(role, 'override pro-rata rent, add-ons, or apply promos');

  const baseAmount =
    manualBaseAmount !== undefined && manualBaseAmount !== null && manualBaseAmount !== ''
      ? Math.round(Number(manualBaseAmount))
      : Number(invoice.base_amount);

  const isOverridden =
    manualBaseAmount !== undefined &&
    manualBaseAmount !== null &&
    manualBaseAmount !== '' &&
    Math.round(Number(manualBaseAmount)) !== Number(invoice.base_amount);

  let discountAmount = Number(invoice.discount_amount || 0);
  let promoId = invoice.promo_id || null;
  let promoCode = invoice.promo_code || null;
  const mutations = [];

  if (promo && promo.id !== invoice.promo_id) {
    const check = validatePromoForInvoice({ promo, invoiceType: invoice.invoice_type });
    if (!check.valid) {
      throw new Error(check.reason);
    }
    discountAmount = computePromoDiscount(baseAmount, promo);
    promoId = promo.id;
    promoCode = promo.code;
    mutations.push({
      table: 'promos',
      action: 'UPDATE',
      id: promo.id,
      patch: { times_used: Number(promo.times_used || 0) + 1 }
    });
  }

  const { netPayable } = computeInvoiceAmounts({
    baseAmount,
    addonsAmount: Number(addonsAmount ?? invoice.addons_amount ?? 0),
    discountAmount,
    amountPaid: invoice.amount_paid
  });

  mutations.push({
    table: 'invoices',
    action: 'UPDATE',
    id: invoice.id,
    patch: {
      base_amount: baseAmount,
      addons_amount: Number(addonsAmount ?? invoice.addons_amount ?? 0),
      addons_description: addonsDescription ?? invoice.addons_description ?? '',
      promo_id: promoId,
      promo_code: promoCode,
      discount_amount: discountAmount,
      net_payable: netPayable,
      status: resolveInvoiceStatus({
        netPayable,
        amountPaid: invoice.amount_paid,
        dueDate: invoice.due_date
      }),
      is_prorata_overridden: isOverridden ? 1 : invoice.is_prorata_overridden,
      override_reason: isOverridden
        ? overrideReason || 'Admin adjustment'
        : invoice.override_reason,
      formula_breakdown: isOverridden
        ? `${invoice.formula_breakdown} [Admin Override: ₹${baseAmount}${
            overrideReason ? ` — ${overrideReason}` : ''
          }]`
        : invoice.formula_breakdown
    }
  });

  await dbClient.mutate(mutations, role);
}

/**
 * Admin-only: Updates a room's number, display name, sort order, sharing capacity (1–4),
 * and monthly pricing tiers, toggling active bed slots (Bed A..D) safely.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function updateRoomSharingAndRates({
  role,
  unit,
  beds,
  activeStays,
  reservedBookings,
  unitNumber,
  unitName,
  sortOrder,
  newCapacity,
  rent1,
  rent2,
  rent3,
  rent4
}) {
  assertAdmin(role, 'change room numbering, sharing capacity, or rent pricing tiers');

  const trimmedNumber = String(unitNumber ?? unit.unit_number).trim();
  const trimmedName = String(unitName ?? unit.name).trim();
  if (!trimmedNumber || !trimmedName) {
    throw new Error('Room number and display name are required.');
  }

  const check = validateSharingCapacityChange({
    newCapacity,
    beds,
    activeStays,
    reservedBookings
  });
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const cap = Number(newCapacity);
  const mutations = [
    {
      table: 'units',
      action: 'UPDATE',
      id: unit.id,
      patch: {
        unit_number: trimmedNumber,
        name: trimmedName,
        sort_order: Number(sortOrder ?? unit.sort_order ?? 100),
        sharing_capacity: cap,
        rent_1_sharing: Number(rent1),
        rent_2_sharing: Number(rent2),
        rent_3_sharing: Number(rent3),
        rent_4_sharing: Number(rent4)
      }
    }
  ];

  for (const b of beds) {
    const active = b.bed_index <= cap ? 1 : 0;
    if (Number(b.is_active) !== active) {
      mutations.push({ table: 'beds', action: 'UPDATE', id: b.id, patch: { is_active: active } });
    }
  }

  await dbClient.mutate(mutations, role);
}

/**
 * Admin-only: Updates a non-rentable utility or staff room's details.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function updateUtilityUnit({
  role,
  unit,
  unitNumber,
  name,
  assignedStaffName,
  assetsNotes,
  sortOrder
}) {
  assertAdmin(role, 'update facility or staff rooms');
  await dbClient.mutate(
    [
      {
        table: 'units',
        action: 'UPDATE',
        id: unit.id,
        patch: {
          unit_number: String(unitNumber ?? unit.unit_number).trim(),
          name,
          assigned_staff_name: assignedStaffName,
          assets_notes: assetsNotes,
          sort_order: Number(sortOrder ?? unit.sort_order ?? 100)
        }
      }
    ],
    role
  );
}

/**
 * Admin-only: Soft-deletes a unit/room only if it has no active stays or reserved bookings.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function deleteUnitAdmin({ role, unit, activeStays, reservedBookings }) {
  assertAdmin(role, 'delete rooms or utility spaces');
  if (activeStays.length > 0) {
    throw new Error('Cannot delete room: one or more beds are currently occupied.');
  }
  if (reservedBookings.length > 0) {
    throw new Error('Cannot delete room: one or more beds have active Advance Bookings.');
  }
  const unitBeds = await dbClient.query(
    'SELECT id FROM beds WHERE unit_id = ? AND deleted_at IS NULL',
    [unit.id]
  );
  const mutations = [
    { table: 'units', action: 'SOFT_DELETE', id: unit.id },
    ...unitBeds.map((b) => ({ table: 'beds', action: 'SOFT_DELETE', id: b.id }))
  ];
  await dbClient.mutate(mutations, role);
}

/**
 * Admin-only: Creates a new Building with initial Floors for multi-building expansion.
 * @param {object} params
 * @returns {Promise<string>}
 */
export async function createBuildingAdmin({ role, name, code, address = '', totalFloors = 1 }) {
  assertAdmin(role, 'add new buildings');
  const buildingId = generateUUID();
  const floorCount = Math.max(1, Number(totalFloors || 1));
  const mutations = [
    {
      table: 'buildings',
      action: 'INSERT',
      record: {
        id: buildingId,
        name: name.trim(),
        code: code.trim().toUpperCase(),
        address: address.trim(),
        total_floors: floorCount
      }
    }
  ];

  for (let f = 1; f <= floorCount; f += 1) {
    mutations.push({
      table: 'floors',
      action: 'INSERT',
      record: {
        id: generateUUID(),
        building_id: buildingId,
        floor_number: f,
        name: `Floor ${f}`
      }
    });
  }

  await dbClient.mutate(mutations, role);
  return buildingId;
}

/**
 * Admin-only: Adds a new rentable room (with 4 bed slots) or non-rentable space to a floor.
 * @param {object} params
 * @returns {Promise<string>}
 */
export async function createUnitAdmin({
  role,
  buildingId,
  floorId,
  unitNumber,
  name,
  unitType = 'RENTABLE',
  sharingCapacity = 2,
  rent1 = 16000,
  rent2 = 10500,
  rent3 = 8500,
  rent4 = 7000,
  assetsNotes = '',
  sortOrder = 100
}) {
  assertAdmin(role, 'add rooms or utility spaces');
  const unitId = generateUUID();
  const isRentable = unitType === 'RENTABLE' ? 1 : 0;
  const cap = isRentable ? Number(sharingCapacity || 2) : 0;

  const mutations = [
    {
      table: 'units',
      action: 'INSERT',
      record: {
        id: unitId,
        building_id: buildingId,
        floor_id: floorId,
        unit_number: String(unitNumber).trim(),
        name: name.trim(),
        unit_type: unitType,
        is_rentable: isRentable,
        sharing_capacity: cap,
        rent_1_sharing: Number(rent1),
        rent_2_sharing: Number(rent2),
        rent_3_sharing: Number(rent3),
        rent_4_sharing: Number(rent4),
        assigned_staff_name: '',
        assets_notes: assetsNotes.trim(),
        sort_order: Number(sortOrder || 100)
      }
    }
  ];

  if (isRentable) {
    const labels = ['Bed A', 'Bed B', 'Bed C', 'Bed D'];
    for (let i = 0; i < 4; i += 1) {
      mutations.push({
        table: 'beds',
        action: 'INSERT',
        record: {
          id: generateUUID(),
          unit_id: unitId,
          bed_label: labels[i],
          bed_index: i + 1,
          is_active: i < cap ? 1 : 0,
          status: 'FREE'
        }
      });
    }
  }

  await dbClient.mutate(mutations, role);
  return unitId;
}

/**
 * Admin-only: Creates or updates a Promo code.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function savePromoAdmin({ role, existingId = null, promoData }) {
  assertAdmin(role, 'manage promo codes');
  if (existingId) {
    await dbClient.mutate(
      [{ table: 'promos', action: 'UPDATE', id: existingId, patch: promoData }],
      role
    );
    return;
  }
  await dbClient.mutate(
    [
      {
        table: 'promos',
        action: 'INSERT',
        record: { id: generateUUID(), times_used: 0, ...promoData }
      }
    ],
    role
  );
}

/**
 * Admin-only: Soft-deletes a record from any synced table.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function softDeleteRecordAdmin({ role, table, id }) {
  assertAdmin(role, `delete records from ${table}`);
  await dbClient.mutate([{ table, action: 'SOFT_DELETE', id }], role);
}

/**
 * Admin-only: Updates a PG-wide setting row.
 * @param {object} params
 * @returns {Promise<void>}
 */
export async function saveSettingAdmin({ role, settingRow, newValue }) {
  assertAdmin(role, 'modify PG settings');
  await dbClient.mutate(
    [
      {
        table: 'settings',
        action: 'UPDATE',
        id: settingRow.id,
        patch: { setting_value: String(newValue) }
      }
    ],
    role
  );
}