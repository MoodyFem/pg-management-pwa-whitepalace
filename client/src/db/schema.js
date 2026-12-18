import { deterministicUUID } from './uuid.js';

export const INITIAL_SCHEMA_VERSION = 1;
export const SEED_TIMESTAMP = '2025-01-01T00:00:00.000Z';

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

  `CREATE INDEX IF NOT EXISTS idx_units_floor ON units(floor_id);`,
  `CREATE INDEX IF NOT EXISTS idx_beds_unit ON beds(unit_id);`,
  `CREATE INDEX IF NOT EXISTS idx_stays_bed_status ON stays(bed_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_bed_status ON bookings(bed_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_invoices_stay ON invoices(stay_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_payments_tenant ON payments(tenant_id, payment_date);`
];

export const TABLE_COLUMNS = {
  buildings: ['id', 'name', 'code', 'address', 'total_floors', 'created_at', 'updated_at', 'deleted_at'],
  floors: ['id', 'building_id', 'floor_number', 'name', 'created_at', 'updated_at', 'deleted_at'],
  units: [
    'id', 'building_id', 'floor_id', 'unit_number', 'name', 'unit_type', 'is_rentable',
    'sharing_capacity', 'rent_1_sharing', 'rent_2_sharing', 'rent_3_sharing', 'rent_4_sharing',
    'assigned_staff_name', 'assets_notes', 'sort_order', 'created_at', 'updated_at', 'deleted_at'
  ],
  beds: ['id', 'unit_id', 'bed_label', 'bed_index', 'is_active', 'status', 'created_at', 'updated_at', 'deleted_at'],
  tenants: [
    'id', 'full_name', 'phone', 'email', 'emergency_contact', 'id_proof_type',
    'id_proof_number', 'occupation', 'permanent_address', 'notes', 'created_at', 'updated_at', 'deleted_at'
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
    'billing_cycle_day', 'prorata_divisor_mode', 'grace_until_date', 'grace_notes','monthly_rent', 'daily_rate', 'number_of_days',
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
    'recorded_by_role', 'notes', 'created_at', 'updated_at', 'deleted_at'
  ],
  promos: [
    'id', 'code', 'title', 'description', 'discount_type', 'discount_value', 'applies_to',
    'valid_from', 'valid_to', 'usage_limit', 'times_used', 'is_active',
    'created_at', 'updated_at', 'deleted_at'
  ],
  settings: ['id', 'setting_key', 'setting_value', 'description', 'created_at', 'updated_at', 'deleted_at']
};

export function seedInitialPropertyData(db) {
  const existingBuilding = db.exec('SELECT COUNT(*) AS cnt FROM buildings');
  const count = existingBuilding?.[0]?.values?.[0]?.[0] || 0;
  if (count > 0) return;

  const ts = SEED_TIMESTAMP;
  const buildingId = deterministicUUID('seed:building:1');

  db.run('BEGIN TRANSACTION');
  try {
    db.run(
      `INSERT INTO buildings (id, name, code, address, total_floors, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      [buildingId, 'Building 1 (Main PG)', 'BLD-1', '12th Cross, HSR Layout, Bengaluru', 3, ts, ts]
    );

    const floorIds = {
      1: deterministicUUID('seed:floor:1:1'),
      2: deterministicUUID('seed:floor:1:2'),
      3: deterministicUUID('seed:floor:1:3')
    };

    const floorMeta = [
      [floorIds[1], 1, 'Floor 1'],
      [floorIds[2], 2, 'Floor 2'],
      [floorIds[3], 3, 'Floor 3']
    ];

    for (const [fId, fNum, fName] of floorMeta) {
      db.run(
        `INSERT INTO floors (id, building_id, floor_number, name, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        [fId, buildingId, fNum, fName, ts, ts]
      );
    }

    const insertRentableRoom = (floorNum, unitNumber) => {
      const unitId = deterministicUUID(`seed:unit:${unitNumber}`);
      db.run(
        `INSERT INTO units (
          id, building_id, floor_id, unit_number, name, unit_type, is_rentable,
          sharing_capacity, rent_1_sharing, rent_2_sharing, rent_3_sharing, rent_4_sharing,
          assigned_staff_name, assets_notes, sort_order, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, 'RENTABLE', 1, 2, 16000, 10500, 8500, 7000, '', '', 100, ?, ?, NULL)`,
        [unitId, buildingId, floorIds[floorNum], unitNumber, `Room ${unitNumber}`, ts, ts]
      );

      const labels = ['Bed A', 'Bed B', 'Bed C', 'Bed D'];
      for (let i = 0; i < 4; i += 1) {
        const bedId = deterministicUUID(`seed:bed:${unitNumber}:${i + 1}`);
        const isActive = i < 2 ? 1 : 0; // Default 2-sharing active
        db.run(
          `INSERT INTO beds (id, unit_id, bed_label, bed_index, is_active, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
          [bedId, unitId, labels[i], i + 1, isActive, ts, ts]
        );
      }
    };

    // Floor 1: Rooms 101-109 (9 rentable rooms)
    for (let r = 101; r <= 109; r += 1) insertRentableRoom(1, String(r));
    // Floor 2: Rooms 201-209 (9 rentable rooms)
    for (let r = 201; r <= 209; r += 1) insertRentableRoom(2, String(r));
    // Floor 3: Rooms 301-305 (5 rentable rooms)
    for (let r = 301; r <= 305; r += 1) insertRentableRoom(3, String(r));

    // Floor 3: 4 non-rentable common / utility spaces
    const utilitySpaces = [
      {
        unitNumber: '306',
        name: 'Dining Space',
        unitType: 'DINING',
        staff: '',
        notes: 'Common dining tables & seating for residents'
      },
      {
        unitNumber: '307',
        name: 'Small Utility Room',
        unitType: 'UTILITY',
        staff: '',
        notes: 'Cleaning supplies, linen storage & laundry utility'
      },
      {
        unitNumber: '308',
        name: 'Small Kitchen Space',
        unitType: 'KITCHEN',
        staff: '',
        notes: 'Induction cooktop, Fridge'
      },
      {
        unitNumber: '309',
        name: 'Staff Room',
        unitType: 'STAFF_ROOM',
        staff: 'PG Caretaker',
        notes: 'Non-rentable resident staff quarters'
      }
    ];

    for (const space of utilitySpaces) {
      const unitId = deterministicUUID(`seed:unit:${space.unitNumber}`);
      db.run(
        `INSERT INTO units (
          id, building_id, floor_id, unit_number, name, unit_type, is_rentable,
          sharing_capacity, rent_1_sharing, rent_2_sharing, rent_3_sharing, rent_4_sharing,
          assigned_staff_name, assets_notes, sort_order, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, ?, ?, 100, ?, ?, NULL)`,
        [
          unitId,
          buildingId,
          floorIds[3],
          space.unitNumber,
          space.name,
          space.unitType,
          space.staff,
          space.notes,
          ts,
          ts
        ]
      );
    }

    // Default Settings
    const defaultSettings = [
      ['pg_name', 'White Palace Executive Ladies PG', 'Property display name used on receipts'],
      ['pg_phone', '+91 98765 43210', 'Manager contact phone on WhatsApp receipts'],
      ['pg_address', '12th Cross, HSR Layout, Bengaluru', 'PG Address'],
      ['prorata_divisor_mode', 'STANDARD_30', 'Pro-rata divisor: STANDARD_30 or ACTUAL_DAYS'],
      ['daily_rate_min', '300', 'Minimum daily stay tariff (INR)'],
      ['daily_rate_max', '500', 'Maximum daily stay tariff (INR)'],
      ['daily_rate_default', '400', 'Default daily stay tariff (INR)'],
      ['default_security_deposit', '10000', 'Suggested default security deposit (INR)'],
      ['admin_pin', '9999', 'Super Admin PIN passcode'],
      ['staff_pin', '1234', 'Staff PIN passcode'],
      ['auto_whatsapp_receipt', '1', 'Auto-open WhatsApp receipt when payment is marked Paid (1/0)']
    ];

    for (const [key, value, desc] of defaultSettings) {
      db.run(
        `INSERT INTO settings (id, setting_key, setting_value, description, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        [deterministicUUID(`seed:setting:${key}`), key, value, desc, ts, ts]
      );
    }

    // Default sample promo (Admin-only)
    db.run(
      `INSERT INTO promos (
        id, code, title, description, discount_type, discount_value, applies_to,
        valid_from, valid_to, usage_limit, times_used, is_active, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, NULL)`,
      [
        deterministicUUID('seed:promo:WELCOME500'),
        'WELCOME500',
        'New Resident ₹500 Off',
        'Flat ₹500 off on first month or pro-rata rent',
        'FLAT',
        500,
        'FIRST_MONTH',
        '2025-01-01',
        '2028-12-31',
        100,
        ts,
        ts
      ]
    );

    db.run(
      `INSERT OR REPLACE INTO _sync_meta (key, value) VALUES ('schema_version', ?)`,
      [String(INITIAL_SCHEMA_VERSION)]
    );
    db.run(
      `INSERT OR IGNORE INTO _sync_meta (key, value) VALUES ('last_synced_seq', '0')`
    );

    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
}