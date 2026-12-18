const ALLOWED_TABLES = new Set([
  'buildings',
  'floors',
  'units',
  'beds',
  'tenants',
  'bookings',
  'stays',
  'invoices',
  'deposits',
  'payments',
  'promos',
  'settings'
]);

const ADMIN_ONLY_TABLES = new Set([
  'buildings',
  'floors',
  'units',
  'promos',
  'settings'
]);

const STAFF_NO_DELETE_TABLES = new Set([
  'tenants',
  'stays',
  'invoices',
  'deposits',
  'payments'
]);

export function verifyPinRole(pin, serverConfig) {
  const normalized = String(pin || '').trim();
  if (!normalized) {
    return { valid: false, role: null, error: 'PIN is required.' };
  }
  if (normalized === serverConfig.admin_pin) {
    return { valid: true, role: 'ADMIN' };
  }
  if (normalized === serverConfig.staff_pin) {
    return { valid: true, role: 'STAFF' };
  }
  return { valid: false, role: null, error: 'Invalid PIN passcode.' };
}

export function validateOperation(role, op, serverConfig) {
  if (!op || !op.client_op_id || !op.op_type || !op.payload_json) {
    return { allowed: false, reason: 'Malformed operation payload.' };
  }

  let payload;
  try {
    payload = typeof op.payload_json === 'string'
      ? JSON.parse(op.payload_json)
      : op.payload_json;
  } catch {
    return { allowed: false, reason: 'Invalid JSON payload in operation.' };
  }

  if (op.op_type === 'DDL') {
    if (role !== 'ADMIN') {
      return {
        allowed: false,
        reason: 'RBAC Denied: Only Super Admin can execute schema (DDL) changes.'
      };
    }
    const sql = String(payload?.sql_statement || '').trim();
    if (!/^(CREATE\s+TABLE|ALTER\s+TABLE|CREATE\s+INDEX)\s+/i.test(sql)) {
      return {
        allowed: false,
        reason: 'DDL statement must begin with CREATE TABLE, ALTER TABLE, or CREATE INDEX.'
      };
    }
    return { allowed: true, payload };
  }

  if (op.op_type !== 'DML') {
    return { allowed: false, reason: `Unsupported op_type: ${op.op_type}` };
  }

  if (!ALLOWED_TABLES.has(op.table_name)) {
    return { allowed: false, reason: `Unknown or protected table: ${op.table_name}` };
  }

  if (role === 'ADMIN') {
    return { allowed: true, payload };
  }

  if (role !== 'STAFF') {
    return { allowed: false, reason: 'Unrecognized role.' };
  }

  if (ADMIN_ONLY_TABLES.has(op.table_name)) {
    return {
      allowed: false,
      reason: `RBAC Denied: Staff cannot modify "${op.table_name}".`
    };
  }

  if (op.table_name === 'beds' && op.action !== 'UPDATE') {
    return {
      allowed: false,
      reason: 'RBAC Denied: Staff can only update bed occupancy status.'
    };
  }

  if (
    STAFF_NO_DELETE_TABLES.has(op.table_name) &&
    (op.action === 'SOFT_DELETE' || payload.deleted_at != null)
  ) {
    return {
      allowed: false,
      reason: `RBAC Denied: Staff cannot delete records from "${op.table_name}".`
    };
  }

  if (op.table_name === 'invoices') {
    if (payload.promo_id != null || Number(payload.discount_amount || 0) > 0) {
      return {
        allowed: false,
        reason: 'RBAC Denied: Staff cannot apply promo codes or discounts.'
      };
    }
    if (Number(payload.is_prorata_overridden || 0) === 1) {
      return {
        allowed: false,
        reason: 'RBAC Denied: Staff cannot manually override pro-rata amounts.'
      };
    }
  }

  if (op.table_name === 'stays') {
    if (payload.status === 'VACATED') {
      return {
        allowed: false,
        reason: 'RBAC Denied: Only Super Admin can vacate or mark a bed vacant.'
      };
    }
    if (payload.grace_until_date != null && payload.grace_until_date !== '') {
      return {
        allowed: false,
        reason: 'RBAC Denied: Only Super Admin can set or extend a grace period.'
      };
    }
  }

  if (op.table_name === 'stays' && payload.stay_type === 'DAILY' && payload.status === 'ACTIVE') {
    const rate = Number(payload.daily_rate);
    if (
      Number.isNaN(rate) ||
      rate < serverConfig.daily_rate_min ||
      rate > serverConfig.daily_rate_max
    ) {
      return {
        allowed: false,
        reason: `Daily rate ₹${rate} is outside Admin-configured bounds (₹${serverConfig.daily_rate_min}–₹${serverConfig.daily_rate_max}).`
      };
    }
  }

  if (op.table_name === 'deposits') {
    if (
      Number(payload.refund_approved_by_admin || 0) === 1 ||
      payload.refund_status === 'APPROVED_REFUND' ||
      payload.refund_status === 'REFUNDED'
    ) {
      return {
        allowed: false,
        reason: 'RBAC Denied: Only Super Admin can approve or issue deposit refunds.'
      };
    }
  }

  if (op.table_name === 'payments' && payload.payment_category === 'DEPOSIT_REFUND') {
    return {
      allowed: false,
      reason: 'RBAC Denied: Only Super Admin can record deposit refunds.'
    };
  }

  return { allowed: true, payload };
}