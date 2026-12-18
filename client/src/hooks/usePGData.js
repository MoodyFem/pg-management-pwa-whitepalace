import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dbClient } from '../db/dbClient.js';
import { syncEngine } from '../sync/syncEngine.js';
import { evaluateBedStatus } from '../domain/availability.js';
import {
  buildMissingMonthlyCycleInvoices,
  resolveInvoiceStatus
} from '../domain/billing.js';
import { todayISO } from '../domain/formatters.js';

/**
 * Reactive hook that initializes the SQLite Web Worker + WebSocket SyncEngine,
 * subscribes to local/remote DB changes, enriches relational PG views, and
 * deterministically generates missing recurring monthly cycle invoices per stay.
 * @returns {{ready: boolean, syncState: object, data: object, reload: Function}}
 */
export function usePGData() {
  const [ready, setReady] = useState(false);
  const [syncState, setSyncState] = useState(() => syncEngine.getSnapshot());
  const [raw, setRaw] = useState({
    buildings: [],
    floors: [],
    units: [],
    beds: [],
    tenants: [],
    bookings: [],
    stays: [],
    invoices: [],
    deposits: [],
    payments: [],
    promos: [],
    settings: []
  });

  const cycleGenLockRef = useRef(false);

  const loadAll = useCallback(async () => {
    const [
      buildings,
      floors,
      units,
      beds,
      tenants,
      bookings,
      stays,
      invoices,
      deposits,
      payments,
      promos,
      settings
    ] = await Promise.all([
      dbClient.query('SELECT * FROM buildings WHERE deleted_at IS NULL ORDER BY name ASC'),
      dbClient.query('SELECT * FROM floors WHERE deleted_at IS NULL ORDER BY floor_number ASC'),
      dbClient.query(
        'SELECT * FROM units WHERE deleted_at IS NULL ORDER BY COALESCE(sort_order, 100) ASC, CAST(unit_number AS INTEGER) ASC, unit_number ASC'
      ),
      dbClient.query('SELECT * FROM beds WHERE deleted_at IS NULL ORDER BY bed_index ASC'),
      dbClient.query('SELECT * FROM tenants WHERE deleted_at IS NULL ORDER BY full_name ASC'),
      dbClient.query('SELECT * FROM bookings WHERE deleted_at IS NULL ORDER BY expected_checkin_date ASC'),
      dbClient.query('SELECT * FROM stays WHERE deleted_at IS NULL ORDER BY created_at DESC'),
      dbClient.query('SELECT * FROM invoices WHERE deleted_at IS NULL ORDER BY due_date ASC, period_start ASC'),
      dbClient.query('SELECT * FROM deposits WHERE deleted_at IS NULL ORDER BY created_at DESC'),
      dbClient.query('SELECT * FROM payments WHERE deleted_at IS NULL ORDER BY payment_date DESC, created_at DESC'),
      dbClient.query('SELECT * FROM promos WHERE deleted_at IS NULL ORDER BY created_at DESC'),
      dbClient.query('SELECT * FROM settings WHERE deleted_at IS NULL ORDER BY setting_key ASC')
    ]);

    setRaw({
      buildings,
      floors,
      units,
      beds,
      tenants,
      bookings,
      stays,
      invoices,
      deposits,
      payments,
      promos,
      settings
    });

    if (!cycleGenLockRef.current) {
      const missing = [];

      for (const stay of stays) {
        if (stay.stay_type === 'MONTHLY' && stay.status === 'ACTIVE') {
          missing.push(
            ...buildMissingMonthlyCycleInvoices({
              stay,
              existingInvoices: invoices,
              divisorMode: stay.prorata_divisor_mode || 'STANDARD_30'
            })
          );
        }
      }

      if (missing.length > 0) {
        cycleGenLockRef.current = true;
        try {
          const role = syncEngine.getSnapshot().role;
          await dbClient.mutate(
            missing.map((rec) => ({ table: 'invoices', action: 'INSERT', record: rec })),
            role
          );
        } finally {
          cycleGenLockRef.current = false;
        }
      }
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const unsubSync = syncEngine.subscribe((snap) => {
      if (mounted) setSyncState(snap);
    });
    const unsubDb = dbClient.onDbChange(() => {
      if (mounted) loadAll();
    });

    (async () => {
      await dbClient.init();
      await syncEngine.start();
      await loadAll();
      if (mounted) setReady(true);
    })();

    return () => {
      mounted = false;
      unsubSync();
      unsubDb();
    };
  }, [loadAll]);

  const data = useMemo(() => {
    const today = todayISO();
    const settingsMap = Object.fromEntries(raw.settings.map((s) => [s.setting_key, s.setting_value]));
    const settingsRowsByKey = Object.fromEntries(raw.settings.map((s) => [s.setting_key, s]));
    const tenantById = Object.fromEntries(raw.tenants.map((t) => [t.id, t]));
    const buildingById = Object.fromEntries(raw.buildings.map((b) => [b.id, b]));
    const floorById = Object.fromEntries(raw.floors.map((f) => [f.id, f]));
    const unitById = Object.fromEntries(raw.units.map((u) => [u.id, u]));
    const bedById = Object.fromEntries(raw.beds.map((b) => [b.id, b]));
    const stayById = Object.fromEntries(raw.stays.map((s) => [s.id, s]));

    const normalizedBookings = raw.bookings.map((bk) => ({
      ...bk,
      status: String(bk.status || 'RESERVED').toUpperCase()
    }));

    const activeStayByBedId = {};
    for (const st of raw.stays) {
      if (String(st.status || '').toUpperCase() === 'ACTIVE') {
        const tenant = tenantById[st.tenant_id];
        activeStayByBedId[st.bed_id] = {
          ...st,
          tenant_name: tenant?.full_name || 'Unknown',
          tenant_phone: tenant?.phone || '',
          inGracePeriod: Boolean(st.grace_until_date && st.grace_until_date >= today)
        };
      }
    }

    const reservedBookingsByBedId = {};
    for (const bk of normalizedBookings) {
      if (bk.status === 'RESERVED') {
        const tenant = tenantById[bk.tenant_id];
        const enrichedBk = {
          ...bk,
          tenant_name: tenant?.full_name || 'Guest',
          tenant_phone: tenant?.phone || '',
          unit_name: unitById[bk.unit_id]?.name || '',
          bed_label: bedById[bk.bed_id]?.bed_label || ''
        };
        if (!reservedBookingsByBedId[bk.bed_id]) reservedBookingsByBedId[bk.bed_id] = [];
        reservedBookingsByBedId[bk.bed_id].push(enrichedBk);
      }
    }

    const bedStatusById = {};
    const bedsByUnitId = {};
    for (const b of raw.beds) {
      if (!bedsByUnitId[b.unit_id]) bedsByUnitId[b.unit_id] = [];
      bedsByUnitId[b.unit_id].push(b);
      bedStatusById[b.id] = evaluateBedStatus({
        bed: b,
        activeStay: activeStayByBedId[b.id] || null,
        reservedBookings: reservedBookingsByBedId[b.id] || []
      });
    }

    const enrichedInvoices = raw.invoices
      .filter((inv) => !inv.stay_id || Boolean(stayById[inv.stay_id]))
      .map((inv) => {
        const stay = stayById[inv.stay_id];
        const balance = Math.max(0, Number(inv.net_payable) - Number(inv.amount_paid));
        const computedStatus = resolveInvoiceStatus({
          netPayable: inv.net_payable,
          amountPaid: inv.amount_paid,
          dueDate: inv.due_date,
          graceUntilDate: stay?.grace_until_date || null,
          today
        });

        return {
          ...inv,
          computedStatus,
          balance,
          tenant_name: tenantById[inv.tenant_id]?.full_name || 'Resident',
          tenant_phone: tenantById[inv.tenant_id]?.phone || '',
          unit_name: unitById[inv.unit_id]?.name || '',
          unit_number: unitById[inv.unit_id]?.unit_number || '',
          bed_label: bedById[inv.bed_id]?.bed_label || ''
        };
      });

    const enrichedDeposits = raw.deposits
      .filter((dep) => !dep.stay_id || Boolean(stayById[dep.stay_id]))
      .map((dep) => {
        const stay = stayById[dep.stay_id];
        return {
          ...dep,
          tenant_name: tenantById[dep.tenant_id]?.full_name || 'Resident',
          tenant_phone: tenantById[dep.tenant_id]?.phone || '',
          unit_name: stay ? unitById[stay.unit_id]?.name || '' : '',
          bed_label: stay ? bedById[stay.bed_id]?.bed_label || '' : '',
          balance: Math.max(0, Number(dep.expected_amount) - Number(dep.paid_amount))
        };
      });

    const activeBeds = raw.beds.filter(
      (b) => Number(b.is_active) === 1 && Boolean(unitById[b.unit_id])
    );

    return {
      ...raw,
      payments: raw.payments.filter((p) => !p.stay_id || Boolean(stayById[p.stay_id])),
      bookings: normalizedBookings,
      settingsMap,
      settingsRowsByKey,
      tenantById,
      buildingById,
      floorById,
      unitById,
      bedById,
      stayById,
      activeStayByBedId,
      reservedBookingsByBedId,
      bedStatusById,
      bedsByUnitId,
      enrichedInvoices,
      enrichedDeposits,
      stats: {
        totalActiveBeds: activeBeds.length,
        vacantBedsCount: activeBeds.filter((b) => !activeStayByBedId[b.id]).length,
        occupiedMonthlyCount: activeBeds.filter((b) => activeStayByBedId[b.id]?.stay_type === 'MONTHLY').length,
        occupiedDailyCount: activeBeds.filter((b) => activeStayByBedId[b.id]?.stay_type === 'DAILY').length,
        reservedCount: normalizedBookings.filter((b) => b.status === 'RESERVED').length,
        overdueInvoicesCount: enrichedInvoices.filter((i) => i.computedStatus === 'OVERDUE').length
      }
    };
  }, [raw]);

  return { ready, syncState, data, reload: loadAll };
}