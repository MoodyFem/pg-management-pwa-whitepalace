import { dbClient } from '../db/dbClient.js';
import { deterministicUUID } from '../db/uuid.js';

/**
 * Admin-only service to configure a room's physical max_capacity (1–6),
 * dynamic active_sharing mode (1..max_capacity), room numbering/order, and per-bed rent tiers.
 * Ensures bed slots A..F exist up to maxCapacity and blocks lowering activeSharing
 * below currently occupied or reserved beds.
 * @param {object} params
 * @param {'ADMIN'|'STAFF'} params.role
 * @param {string} params.unitId
 * @param {number} params.maxCapacity
 * @param {number} params.activeSharing
 * @param {number} [params.defaultMonthlyRent]
 * @param {string} [params.unitNumber]
 * @param {string} [params.unitName]
 * @param {number} [params.sortOrder]
 * @param {number} [params.rent1]
 * @param {number} [params.rent2]
 * @param {number} [params.rent3]
 * @param {number} [params.rent4]
 * @returns {Promise<void>}
 */
export async function updateRoomCapacityAndSharing({
  role = 'ADMIN',
  unitId,
  maxCapacity,
  activeSharing,
  defaultMonthlyRent,
  unitNumber,
  unitName,
  sortOrder,
  rent1,
  rent2,
  rent3,
  rent4
}) {
  if (role !== 'ADMIN') {
    throw new Error('RBAC Denied: Only Super Admin can configure room capacity or sharing mode.');
  }

  const maxCap = Number(maxCapacity);
  const activeShare = Number(activeSharing);

  if (!Number.isInteger(maxCap) || maxCap < 1 || maxCap > 6) {
    throw new Error('Physical room capacity (max_capacity) must be between 1 and 6 beds.');
  }
  if (!Number.isInteger(activeShare) || activeShare < 1 || activeShare > maxCap) {
    throw new Error(`Active sharing (${activeShare}) must be between 1 and ${maxCap}.`);
  }

  const unit = await dbClient.queryOne(
    'SELECT * FROM units WHERE id = ? AND deleted_at IS NULL',
    [unitId]
  );
  if (!unit) {
    throw new Error('Room not found.');
  }

  const existingBeds = await dbClient.query(
    'SELECT * FROM beds WHERE unit_id = ? AND deleted_at IS NULL ORDER BY bed_index ASC',
    [unitId]
  );
  const activeStays = await dbClient.query(
    "SELECT * FROM stays WHERE unit_id = ? AND status = 'ACTIVE' AND deleted_at IS NULL",
    [unitId]
  );
  const reservedBookings = await dbClient.query(
    "SELECT * FROM bookings WHERE unit_id = ? AND status = 'RESERVED' AND deleted_at IS NULL",
    [unitId]
  );

  if (activeShare < activeStays.length) {
    throw new Error(
      `Cannot reduce sharing to ${activeShare}: ${activeStays.length} bed(s) are currently occupied.`
    );
  }

  const occupiedBedIds = new Set(activeStays.map((s) => s.bed_id));
  const reservedBedIds = new Set(reservedBookings.map((b) => b.bed_id));

  for (const b of existingBeds) {
    if (b.bed_index > activeShare) {
      if (occupiedBedIds.has(b.id)) {
        throw new Error(
          `Cannot switch to ${activeShare}-sharing: ${b.bed_label} is currently occupied. Vacate or move that resident first.`
        );
      }
      if (reservedBedIds.has(b.id)) {
        throw new Error(
          `Cannot switch to ${activeShare}-sharing: ${b.bed_label} has an active Advance Booking.`
        );
      }
    }
  }

  const nextRent1 = Number(
    activeShare === 1 && defaultMonthlyRent !== undefined
      ? defaultMonthlyRent
      : rent1 ?? unit.rent_1_sharing
  );
  const nextRent2 = Number(
    activeShare === 2 && defaultMonthlyRent !== undefined
      ? defaultMonthlyRent
      : rent2 ?? unit.rent_2_sharing
  );
  const nextRent3 = Number(
    activeShare === 3 && defaultMonthlyRent !== undefined
      ? defaultMonthlyRent
      : rent3 ?? unit.rent_3_sharing
  );
  const nextRent4 = Number(
    activeShare >= 4 && defaultMonthlyRent !== undefined
      ? defaultMonthlyRent
      : rent4 ?? unit.rent_4_sharing
  );

  const trimmedNumber = String(unitNumber ?? unit.unit_number).trim();
  const trimmedName = String(unitName ?? unit.name).trim();
  if (!trimmedNumber || !trimmedName) {
    throw new Error('Room number and display name are required.');
  }

  const mutations = [
    {
      table: 'units',
      action: 'UPDATE',
      id: unit.id,
      patch: {
        unit_number: trimmedNumber,
        name: trimmedName,
        sort_order: Number(sortOrder ?? unit.sort_order ?? 100),
        max_capacity: maxCap,
        active_sharing: activeShare,
        sharing_capacity: activeShare,
        rent_1_sharing: nextRent1,
        rent_2_sharing: nextRent2,
        rent_3_sharing: nextRent3,
        rent_4_sharing: nextRent4
      }
    }
  ];

  const bedByIndex = Object.fromEntries(existingBeds.map((b) => [Number(b.bed_index), b]));
  for (let idx = 1; idx <= maxCap; idx += 1) {
    const shouldBeActive = idx <= activeShare ? 1 : 0;
    const existing = bedByIndex[idx];
    if (existing) {
      if (Number(existing.is_active) !== shouldBeActive) {
        mutations.push({
          table: 'beds',
          action: 'UPDATE',
          id: existing.id,
          patch: { is_active: shouldBeActive }
        });
      }
    } else {
      const label = `Bed ${String.fromCharCode(64 + idx)}`;
      mutations.push({
        table: 'beds',
        action: 'INSERT',
        record: {
          id: deterministicUUID(`bed:${unit.id}:${idx}`),
          unit_id: unit.id,
          bed_label: label,
          bed_index: idx,
          is_active: shouldBeActive,
          status: 'FREE'
        }
      });
    }
  }

  // Deactivate any spare beds above maxCap
  for (const b of existingBeds) {
    if (Number(b.bed_index) > maxCap && Number(b.is_active) !== 0) {
      mutations.push({
        table: 'beds',
        action: 'UPDATE',
        id: b.id,
        patch: { is_active: 0 }
      });
    }
  }

  await dbClient.mutate(mutations, role);
}