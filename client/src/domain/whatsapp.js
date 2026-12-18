import { formatDateDisplay, formatINR } from './formatters.js';

export function buildInvoiceWhatsAppText({
  pgName = 'White Palace Executive Laides PG',
  tenantName,
  roomLabel,
  bedLabel,
  invoice,
  deposit,
  recentPayment
}) {
  const lines = [
    `*${pgName} — Rent / Stay Receipt*`,
    `Resident: *${tenantName}*`,
    `Room: *${roomLabel}* (${bedLabel})`,
    `Period: ${formatDateDisplay(invoice.period_start)} – ${formatDateDisplay(invoice.period_end)} (${invoice.total_days} days)`,
    `--------------------------------`
  ];

  if (invoice.formula_breakdown) {
    lines.push(`Math: ${invoice.formula_breakdown}`);
  }
  lines.push(`Base Amount: ${formatINR(invoice.base_amount)}`);

  if (Number(invoice.addons_amount) > 0) {
    lines.push(
      `Add-ons (${invoice.addons_description || 'Extra'}): +${formatINR(invoice.addons_amount)}`
    );
  }
  if (Number(invoice.discount_amount) > 0) {
    lines.push(
      `Discount (${invoice.promo_code || 'Promo'}): -${formatINR(invoice.discount_amount)}`
    );
  }

  lines.push(`*Net Payable: ${formatINR(invoice.net_payable)}*`);
  lines.push(`Paid: ${formatINR(invoice.amount_paid)}`);

  const balance = Math.max(0, Number(invoice.net_payable) - Number(invoice.amount_paid));
  lines.push(`Balance Due: *${formatINR(balance)}*`);
  lines.push(`Status: *${invoice.status}*`);

  if (recentPayment) {
    lines.push(
      `Latest Payment: ${formatINR(recentPayment.amount)} via ${recentPayment.payment_mode} on ${formatDateDisplay(
        recentPayment.payment_date
      )}${recentPayment.transaction_ref ? ` (Ref: ${recentPayment.transaction_ref})` : ''}`
    );
  }

  if (deposit && Number(deposit.expected_amount) > 0) {
    const depBal = Math.max(0, Number(deposit.expected_amount) - Number(deposit.paid_amount));
    lines.push(
      `Security Deposit: Paid ${formatINR(deposit.paid_amount)} / ${formatINR(
        deposit.expected_amount
      )}${depBal > 0 ? ` (Pending: ${formatINR(depBal)})` : ' (Settled)'}`
    );
  }

  lines.push(`Thank you!`);
  return lines.join('\n');
}

export function buildDepositWhatsAppText({
  pgName = 'White Palace Executive Ladies PG',
  tenantName,
  roomLabel,
  bedLabel,
  deposit
}) {
  const lines = [
    `*${pgName} — Security Deposit Summary*`,
    `Resident: *${tenantName}*`,
    `Room: *${roomLabel}* (${bedLabel})`,
    `Expected Deposit: ${formatINR(deposit.expected_amount)}`,
    `Paid Deposit: ${formatINR(deposit.paid_amount)}`
  ];

  if (Number(deposit.deduction_amount) > 0) {
    lines.push(
      `Deductions (${deposit.deduction_reason || 'Damages/Dues'}): -${formatINR(
        deposit.deduction_amount
      )}`
    );
  }
  if (Number(deposit.refunded_amount) > 0) {
    lines.push(
      `Refunded: ${formatINR(deposit.refunded_amount)} via ${deposit.refund_mode || 'UPI'} on ${formatDateDisplay(
        deposit.refund_date
      )}`
    );
  }
  lines.push(`Status: *${deposit.refund_status}*`);
  return lines.join('\n');
}

export function buildPaidConfirmationWhatsAppText({
  pgName = 'White Palace Executive Ladies PG',
  tenantName,
  amountPaid,
  roomNo,
  bedLabel,
  periodLabel,
  invoiceId
}) {
  const shortReceipt = String(invoiceId || '').slice(0, 8).toUpperCase();
  return `Thank you, ${tenantName}! Your rent payment of ${formatINR(
    amountPaid
  )} for Room ${roomNo} (${bedLabel}) at ${pgName} for ${periodLabel} is confirmed. Receipt #${shortReceipt}.`;
}

export function openWhatsAppShare({ phone, message }) {
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const targetPhone =
    cleanPhone.length === 10
      ? `91${cleanPhone}`
      : cleanPhone.length >= 11
      ? cleanPhone
      : '';
  const encoded = encodeURIComponent(message);
  const url = targetPhone
    ? `https://wa.me/${targetPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}