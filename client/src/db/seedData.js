import { deterministicUUID } from './uuid.js';

export const INITIAL_SCHEMA_VERSION = 1;
export const SEED_TIMESTAMP = '2025-01-01T00:00:00.000Z';

function queryColumnNames(db, tableName) {
  const res = db.exec(`PRAGMA table_info(${tableName})`);
  const rows = res?.[0]?.values || [];
  return new Set(rows.map((r) => r[1]));
}

/**
 * Runs idempotent startup schema/data migrations for existing IndexedDB snapshots:
 * 1. Adds KYC, payment screenshot, grace period, sort_order, max_capacity, and active_sharing columns.
 * 2. Backfills max_capacity and active_sharing on existing rentable units.
 * 3. Renames any existing "Building 1..." record to "White Palace".
 * 4. Purges vacate_logs rows older than 180 days (6 months).
 * @param {object} db sql.js Database instance
 */
export function runStartupMaintenance(db) {
  const tenantCols = queryColumnNames(db, 'tenants');
  const tenantMigrations = [
    ['id_type', "TEXT DEFAULT 'AADHAAR_VID'"],
    ['id_number', "TEXT DEFAULT ''"],
    ['photo_data', "TEXT DEFAULT ''"],
    ['id_front_data', "TEXT DEFAULT ''"],
    ['id_back_data', "TEXT DEFAULT ''"],
    ['reg_form_data', "TEXT DEFAULT ''"]
  ];
  for (const [col, def] of tenantMigrations) {
    if (!tenantCols.has(col)) {
      db.run(`ALTER TABLE tenants ADD COLUMN ${col} ${def}`);
    }
  }

  const paymentCols = queryColumnNames(db, 'payments');
  if (!paymentCols.has('screenshot_data')) {
    db.run("ALTER TABLE payments ADD COLUMN screenshot_data TEXT DEFAULT ''");
  }
  if (!paymentCols.has('paid_on')) {
    db.run("ALTER TABLE payments ADD COLUMN paid_on TEXT DEFAULT ''");
  }

  const stayCols = queryColumnNames(db, 'stays');
  if (!stayCols.has('prorata_divisor_mode')) {
    db.run("ALTER TABLE stays ADD COLUMN prorata_divisor_mode TEXT DEFAULT 'STANDARD_30'");
  }
  if (!stayCols.has('grace_until_date')) {
    db.run('ALTER TABLE stays ADD COLUMN grace_until_date TEXT');
  }
  if (!stayCols.has('grace_notes')) {
    db.run("ALTER TABLE stays ADD COLUMN grace_notes TEXT DEFAULT ''");
  }

  const bedCols = queryColumnNames(db, 'beds');
  if (!bedCols.has('is_active')) {
    db.run('ALTER TABLE beds ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
  }
  if (!bedCols.has('status')) {
    db.run("ALTER TABLE beds ADD COLUMN status TEXT NOT NULL DEFAULT 'FREE'");
  }

  const unitCols = queryColumnNames(db, 'units');
  if (!unitCols.has('sort_order')) {
    db.run('ALTER TABLE units ADD COLUMN sort_order INTEGER DEFAULT 100');
  }
  if (!unitCols.has('max_capacity')) {
    db.run('ALTER TABLE units ADD COLUMN max_capacity INTEGER DEFAULT 4');
    db.run(`
      UPDATE units
      SET max_capacity = MAX(
        COALESCE((SELECT COUNT(*) FROM beds WHERE beds.unit_id = units.id AND beds.deleted_at IS NULL), 0),
        COALESCE(sharing_capacity, 2),
        2
      )
      WHERE is_rentable = 1
    `);
  }
  if (!unitCols.has('active_sharing')) {
    db.run('ALTER TABLE units ADD COLUMN active_sharing INTEGER DEFAULT 2');
    db.run(`
      UPDATE units
      SET active_sharing = MAX(
        COALESCE((SELECT COUNT(*) FROM beds WHERE beds.unit_id = units.id AND beds.is_active = 1 AND beds.deleted_at IS NULL), 0),
        1
      )
      WHERE is_rentable = 1
    `);
  }

  // Idempotent rename: Building 1 -> White Palace
  const nowIso = new Date().toISOString();
  db.run(
    `UPDATE buildings
     SET name = 'White Palace', updated_at = ?
     WHERE (name LIKE 'Building 1%' OR name = 'Building 1') AND deleted_at IS NULL`,
    [nowIso]
  );

  // Purge vacate_logs older than 180 days (6 months)
  const cutoffDate = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString();
  db.run('DELETE FROM vacate_logs WHERE created_at < ?', [cutoffDate]);
}

/**
 * Seeds initial White Palace property structure, settings, and sample promo if database is empty.
 * Always runs idempotent startup maintenance first.
 * @param {object} db sql.js Database instance
 */
export function seedInitialPropertyData(db) {
  runStartupMaintenance(db);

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
      [buildingId, 'White Palace', 'WP-1', '12th Cross, HSR Layout, Bengaluru', 3, ts, ts]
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
          sharing_capacity, max_capacity, active_sharing,
          rent_1_sharing, rent_2_sharing, rent_3_sharing, rent_4_sharing,
          assigned_staff_name, assets_notes, sort_order, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, 'RENTABLE', 1, 2, 4, 2, 25000, 13000,7500, 6500, '', '', 100, ?, ?, NULL)`,
        [unitId, buildingId, floorIds[floorNum], unitNumber, `Room ${unitNumber}`, ts, ts]
      );

      const labels = ['Bed A', 'Bed B', 'Bed C', 'Bed D'];
      for (let i = 0; i < 4; i += 1) {
        const bedId = deterministicUUID(`seed:bed:${unitNumber}:${i + 1}`);
        const isActive = i < 2 ? 1 : 0;
        db.run(
          `INSERT INTO beds (id, unit_id, bed_label, bed_index, is_active, status, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, 'FREE', ?, ?, NULL)`,
          [bedId, unitId, labels[i], i + 1, isActive, ts, ts]
        );
      }
    };

    for (let r = 101; r <= 109; r += 1) insertRentableRoom(1, String(r));
    for (let r = 201; r <= 209; r += 1) insertRentableRoom(2, String(r));
    for (let r = 301; r <= 305; r += 1) insertRentableRoom(3, String(r));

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
          sharing_capacity, max_capacity, active_sharing,
          rent_1_sharing, rent_2_sharing, rent_3_sharing, rent_4_sharing,
          assigned_staff_name, assets_notes, sort_order, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?, ?, 100, ?, ?, NULL)`,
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

    const defaultSettings = [
      ['pg_name', 'White Palace Executive Ladies PG', 'Property display name used on receipts'],
      ['pg_phone', '+91 98765 43210', 'Manager contact phone on WhatsApp receipts'],
      ['pg_address', '12th Cross, HSR Layout, Bengaluru', 'PG Address'],
      ['prorata_divisor_mode', 'STANDARD_30', 'Pro-rata divisor: STANDARD_30 or ACTUAL_DAYS'],
      ['auto_whatsapp_receipt', '1', 'Show WhatsApp confirmation prompt on Paid (1/0)'],
      ['daily_rate_min', '300', 'Minimum daily stay tariff (INR)'],
      ['daily_rate_max', '500', 'Maximum daily stay tariff (INR)'],
      ['daily_rate_default', '400', 'Default daily stay tariff (INR)'],
      ['default_security_deposit', '2000', 'Suggested default security deposit (INR)'],
      ['admin_pin', '9999', 'Super Admin PIN passcode'],
      ['staff_pin', '1234', 'Staff PIN passcode']
    ];

    for (const [key, value, desc] of defaultSettings) {
      db.run(
        `INSERT INTO settings (id, setting_key, setting_value, description, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        [deterministicUUID(`seed:setting:${key}`), key, value, desc, ts, ts]
      );
    }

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
    db.run(`INSERT OR IGNORE INTO _sync_meta (key, value) VALUES ('last_synced_seq', '0')`);

    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }
}