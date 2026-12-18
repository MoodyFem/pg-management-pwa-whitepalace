import {
  INITIAL_SCHEMA_VERSION,
  SEED_TIMESTAMP,
  runStartupMaintenance,
  seedInitialPropertyData
} from './seedData.js';

export {
  INITIAL_SCHEMA_VERSION,
  SEED_TIMESTAMP,
  runStartupMaintenance,
  seedInitialPropertyData
};

export const SCHEMA_DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS _sync_meta (
    key TEXT PRIMARY KEY,
    value TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS _sync_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_op_id TEXT UNIQUE NOT NULL,
    op_type TEXT NOT NULL,
    table_name TEXT,
    record_id TEXT,
    action TEXT,
    payload_json TEXT NOT NULL,
    schema_version INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    status TEXT DEFAULT 'PENDING',
    error_message TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS buildings (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    address TEXT DEFAULT '',
    total_floors INTEGER DEFAULT 3,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS floors (
    id TEXT PRIMARY KEY,
    building_id TEXT NOT NULL,
    floor_number INTEGER NOT NULL,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS units (
    id TEXT PRIMARY KEY,
    building_id TEXT NOT NULL,
    floor_id TEXT NOT NULL,
    unit_number TEXT NOT NULL,
    name TEXT NOT NULL,
    unit_type TEXT NOT NULL DEFAULT 'RENTABLE',
    is_rentable INTEGER NOT NULL DEFAULT 1,
    sharing_capacity INTEGER NOT NULL DEFAULT 2,
    max_capacity INTEGER DEFAULT 4,
    active_sharing INTEGER DEFAULT 2,
    rent_1_sharing REAL NOT NULL DEFAULT 16000,
    rent_2_sharing REAL NOT NULL DEFAULT 10500,
    rent_3_sharing REAL NOT NULL DEFAULT 8500,
    rent_4_sharing REAL NOT NULL DEFAULT 7000,
    assigned_staff_name TEXT DEFAULT '',
    assets_notes TEXT DEFAULT '',
    sort_order INTEGER DEFAULT 100,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS beds (
    id TEXT PRIMARY KEY,
    unit_id TEXT NOT NULL,
    bed_label TEXT NOT NULL,
    bed_index INTEGER NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'FREE',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT DEFAULT '',
    emergency_contact TEXT DEFAULT '',
    id_proof_type TEXT DEFAULT 'Aadhaar',
    id_proof_number TEXT DEFAULT '',
    id_type TEXT DEFAULT 'AADHAAR_VID',
    id_number TEXT DEFAULT '',
    photo_data TEXT DEFAULT '',
    id_front_data TEXT DEFAULT '',
    id_back_data TEXT DEFAULT '',
    reg_form_data TEXT DEFAULT '',
    occupation TEXT DEFAULT '',
    permanent_address TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    building_id TEXT NOT NULL,
    floor_id TEXT NOT NULL,
    unit_id TEXT NOT NULL,
    bed_id TEXT NOT NULL,
    booking_type TEXT NOT NULL DEFAULT 'MONTHLY',
    status TEXT NOT NULL DEFAULT 'RESERVED',
    requested_sharing INTEGER NOT NULL DEFAULT 2,
    expected_checkin_date TEXT NOT NULL,
    expected_checkout_date TEXT,
    agreed_monthly_rent REAL NOT NULL DEFAULT 0,
    agreed_daily_rate REAL NOT NULL DEFAULT 400,
    agreed_deposit REAL NOT NULL DEFAULT 0,
    advance_token_amount REAL NOT NULL DEFAULT 0,
    advance_payment_mode TEXT DEFAULT 'UPI',
    advance_reference TEXT DEFAULT '',
    billing_cycle_day INTEGER NOT NULL DEFAULT 1,
    notes TEXT DEFAULT '',
    converted_stay_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS stays (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    booking_id TEXT,
    building_id TEXT NOT NULL,
    floor_id TEXT NOT NULL,
    unit_id TEXT NOT NULL,
    bed_id TEXT NOT NULL,
    stay_type TEXT NOT NULL DEFAULT 'MONTHLY',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    check_in_date TEXT NOT NULL,
    expected_checkout_date TEXT,
    actual_checkout_date TEXT,
    billing_cycle_day INTEGER NOT NULL DEFAULT 1,
    prorata_divisor_mode TEXT DEFAULT 'STANDARD_30',
    grace_until_date TEXT,
    grace_notes TEXT DEFAULT '',
    monthly_rent REAL NOT NULL DEFAULT 0,
    daily_rate REAL NOT NULL DEFAULT 400,
    number_of_days INTEGER NOT NULL DEFAULT 0,
    security_deposit_expected REAL NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    stay_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    unit_id TEXT NOT NULL,
    bed_id TEXT NOT NULL,
    invoice_type TEXT NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    due_date TEXT NOT NULL,
    total_days INTEGER NOT NULL DEFAULT 30,
    base_monthly_rent REAL NOT NULL DEFAULT 0,
    daily_rate_used REAL NOT NULL DEFAULT 0,
    divisor_mode TEXT NOT NULL DEFAULT 'STANDARD_30',
    divisor_days INTEGER NOT NULL DEFAULT 30,
    base_amount REAL NOT NULL DEFAULT 0,
    addons_amount REAL NOT NULL DEFAULT 0,
    addons_description TEXT DEFAULT '',
    promo_id TEXT,
    promo_code TEXT,
    discount_amount REAL NOT NULL DEFAULT 0,
    net_payable REAL NOT NULL DEFAULT 0,
    amount_paid REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'PENDING',
    formula_breakdown TEXT DEFAULT '',
    is_prorata_overridden INTEGER NOT NULL DEFAULT 0,
    override_reason TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS deposits (
    id TEXT PRIMARY KEY,
    stay_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    deposit_type TEXT NOT NULL DEFAULT 'SECURITY_DEPOSIT',
    expected_amount REAL NOT NULL DEFAULT 0,
    paid_amount REAL NOT NULL DEFAULT 0,
    deduction_amount REAL NOT NULL DEFAULT 0,
    deduction_reason TEXT DEFAULT '',
    refunded_amount REAL NOT NULL DEFAULT 0,
    refund_status TEXT NOT NULL DEFAULT 'HELD',
    refund_approved_by_admin INTEGER NOT NULL DEFAULT 0,
    refund_date TEXT,
    refund_mode TEXT DEFAULT '',
    refund_reference TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    stay_id TEXT,
    invoice_id TEXT,
    deposit_id TEXT,
    booking_id TEXT,
    payment_category TEXT NOT NULL,
    amount REAL NOT NULL,
    payment_mode TEXT NOT NULL DEFAULT 'UPI',
    transaction_ref TEXT DEFAULT '',
    payment_date TEXT NOT NULL,
    paid_on TEXT DEFAULT '',
    screenshot_data TEXT DEFAULT '',
    recorded_by_role TEXT NOT NULL DEFAULT 'STAFF',
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS promos (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    discount_type TEXT NOT NULL DEFAULT 'FLAT',
    discount_value REAL NOT NULL DEFAULT 0,
    applies_to TEXT NOT NULL DEFAULT 'FIRST_MONTH',
    valid_from TEXT NOT NULL,
    valid_to TEXT NOT NULL,
    usage_limit INTEGER NOT NULL DEFAULT 100,
    times_used INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS settings (
    id TEXT PRIMARY KEY,
    setting_key TEXT UNIQUE NOT NULL,
    setting_value TEXT NOT NULL,
    description TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE TABLE IF NOT EXISTS vacate_logs (
    id TEXT PRIMARY KEY,
    tenant_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    unit_name TEXT NOT NULL,
    bed_label TEXT NOT NULL,
    check_in_date TEXT NOT NULL,
    vacated_date TEXT NOT NULL,
    exit_type TEXT NOT NULL DEFAULT 'VACATED',
    reason TEXT DEFAULT '',
    deposit_refunded REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );`,

  `CREATE INDEX IF NOT EXISTS idx_units_floor ON units(floor_id);`,
  `CREATE INDEX IF NOT EXISTS idx_beds_unit ON beds(unit_id);`,
  `CREATE INDEX IF NOT EXISTS idx_stays_bed_status ON stays(bed_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_bed_status ON bookings(bed_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_invoices_stay ON invoices(stay_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_payments_tenant ON payments(tenant_id, payment_date);`,
  `CREATE INDEX IF NOT EXISTS idx_vacate_logs_created ON vacate_logs(created_at);`
];

export const TABLE_COLUMNS = {
  buildings: ['id', 'name', 'code', 'address', 'total_floors', 'created_at', 'updated_at', 'deleted_at'],
  floors: ['id', 'building_id', 'floor_number', 'name', 'created_at', 'updated_at', 'deleted_at'],
  units: [
    'id', 'building_id', 'floor_id', 'unit_number', 'name', 'unit_type', 'is_rentable',
    'sharing_capacity', 'max_capacity', 'active_sharing',
    'rent_1_sharing', 'rent_2_sharing', 'rent_3_sharing', 'rent_4_sharing',
    'assigned_staff_name', 'assets_notes', 'sort_order', 'created_at', 'updated_at', 'deleted_at'
  ],
  beds: ['id', 'unit_id', 'bed_label', 'bed_index', 'is_active', 'status', 'created_at', 'updated_at', 'deleted_at'],
  tenants: [
    'id', 'full_name', 'phone', 'email', 'emergency_contact', 'id_proof_type',
    'id_proof_number', 'id_type', 'id_number', 'photo_data', 'id_front_data',
    'id_back_data', 'reg_form_data', 'occupation', 'permanent_address', 'notes',
    'created_at', 'updated_at', 'deleted_at'
  ],
  bookings: [
    'id', 'tenant_id', 'building_id', 'floor_id', 'unit_id', 'bed_id', 'booking_type', 'status',
    'requested_sharing', 'expected_checkin_date', 'expected_checkout_date', 'agreed_monthly_rent',
    'agreed_daily_rate', 'agreed_deposit', 'advance_token_amount', 'advance_payment_mode',
    'advance_reference', 'billing_cycle_day', 'notes', 'converted_stay_id',
    'created_at', 'updated_at', 'deleted_at'
  ],
  stays: [
    'id', 'tenant_id', 'booking_id', 'building_id', 'floor_id', 'unit_id', 'bed_id',
    'stay_type', 'status', 'check_in_date', 'expected_checkout_date', 'actual_checkout_date',
    'billing_cycle_day', 'prorata_divisor_mode', 'grace_until_date', 'grace_notes',
    'monthly_rent', 'daily_rate', 'number_of_days',
    'security_deposit_expected', 'notes', 'created_at', 'updated_at', 'deleted_at'
  ],
  invoices: [
    'id', 'stay_id', 'tenant_id', 'unit_id', 'bed_id', 'invoice_type', 'period_start',
    'period_end', 'due_date', 'total_days', 'base_monthly_rent', 'daily_rate_used',
    'divisor_mode', 'divisor_days', 'base_amount', 'addons_amount', 'addons_description',
    'promo_id', 'promo_code', 'discount_amount', 'net_payable', 'amount_paid', 'status',
    'formula_breakdown', 'is_prorata_overridden', 'override_reason',
    'created_at', 'updated_at', 'deleted_at'
  ],
  deposits: [
    'id', 'stay_id', 'tenant_id', 'deposit_type', 'expected_amount', 'paid_amount',
    'deduction_amount', 'deduction_reason', 'refunded_amount', 'refund_status',
    'refund_approved_by_admin', 'refund_date', 'refund_mode', 'refund_reference',
    'notes', 'created_at', 'updated_at', 'deleted_at'
  ],
  payments: [
    'id', 'tenant_id', 'stay_id', 'invoice_id', 'deposit_id', 'booking_id',
    'payment_category', 'amount', 'payment_mode', 'transaction_ref', 'payment_date',
    'paid_on', 'screenshot_data', 'recorded_by_role', 'notes',
    'created_at', 'updated_at', 'deleted_at'
  ],
  promos: [
    'id', 'code', 'title', 'description', 'discount_type', 'discount_value', 'applies_to',
    'valid_from', 'valid_to', 'usage_limit', 'times_used', 'is_active',
    'created_at', 'updated_at', 'deleted_at'
  ],
  settings: ['id', 'setting_key', 'setting_value', 'description', 'created_at', 'updated_at', 'deleted_at'],
  vacate_logs: [
    'id', 'tenant_name', 'phone', 'unit_name', 'bed_label', 'check_in_date',
    'vacated_date', 'exit_type', 'reason', 'deposit_refunded',
    'created_at', 'updated_at', 'deleted_at'
  ]
};