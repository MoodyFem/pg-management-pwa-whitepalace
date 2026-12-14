import React, { useEffect, useState } from 'react';
import { Building2, Database, Plus } from 'lucide-react';
import { dbClient } from '../db/dbClient.js';
import { createBuildingAdmin, createUnitAdmin } from '../services/ledgerActions.js';

/**
 * Admin-only Multi-Building / Room expansion and incremental Schema DDL Migration runner.
 * Returns null for Staff users.
 * @param {object} props
 * @param {object} props.data
 * @param {'ADMIN'|'STAFF'} props.role
 */
export function PropertyAdminPanel({ data, role }) {
  const [bName, setBName] = useState('');
  const [bCode, setBCode] = useState('');
  const [bFloors, setBFloors] = useState('3');

  const [targetBuildingId, setTargetBuildingId] = useState(data.buildings[0]?.id || '');
  const [targetFloorId, setTargetFloorId] = useState('');
  const [unitNumber, setUnitNumber] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitType, setUnitType] = useState('RENTABLE');
  const [sharingCap, setSharingCap] = useState('2');

  const [ddlSql, setDdlSql] = useState('');
  const [ddlDesc, setDdlDesc] = useState('');
  const [schemaVersion, setSchemaVersion] = useState(1);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dbClient.getSyncState().then((s) => setSchemaVersion(s.schemaVersion));
  }, []);

  if (role !== 'ADMIN') return null;

  const floorsForSelected = data.floors.filter((f) => f.building_id === targetBuildingId);
  const effectiveFloorId =
    targetFloorId && floorsForSelected.some((f) => f.id === targetFloorId)
      ? targetFloorId
      : floorsForSelected[0]?.id || '';

  const handleAddBuilding = async (e) => {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    setBusy(true);
    try {
      const id = await createBuildingAdmin({
        role,
        name: bName,
        code: bCode || `BLD-${data.buildings.length + 1}`,
        totalFloors: Number(bFloors)
      });
      setTargetBuildingId(id);
      setBName('');
      setBCode('');
      setStatusMsg('Building & floors added and synced.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddUnit = async (e) => {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    setBusy(true);
    try {
      await createUnitAdmin({
        role,
        buildingId: targetBuildingId,
        floorId: effectiveFloorId,
        unitNumber,
        name: unitName || `Room ${unitNumber}`,
        unitType,
        sharingCapacity: Number(sharingCap)
      });
      setUnitNumber('');
      setUnitName('');
      setStatusMsg('Unit created and synced.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRunDDL = async (e) => {
    e.preventDefault();
    setError('');
    setStatusMsg('');
    setBusy(true);
    try {
      const res = await dbClient.executeDDL({
        sqlStatement: ddlSql,
        description: ddlDesc,
        role
      });
      setSchemaVersion(res.schemaVersion);
      setDdlSql('');
      setDdlDesc('');
      setStatusMsg(`Schema migrated to v${res.schemaVersion} and queued for sync.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Add Building */}
      <form onSubmit={handleAddBuilding} className="pg-card space-y-2.5">
        <div className="flex items-center gap-1.5 font-bold text-slate-900">
          <Building2 className="h-4 w-4 text-teal-700" />
          <span>Add New Building ({data.buildings.length} active)</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            value={bName}
            onChange={(e) => setBName(e.target.value)}
            placeholder="Building Name"
            className="pg-input col-span-2"
            required
          />
          <input
            type="number"
            min="1"
            max="20"
            value={bFloors}
            onChange={(e) => setBFloors(e.target.value)}
            placeholder="Floors"
            className="pg-input font-bold"
            required
          />
        </div>
        <button type="submit" disabled={busy} className="pg-btn-secondary w-full">
          <Plus className="h-4 w-4" /> Add Building + Floors
        </button>
      </form>

      {/* Add Room / Space */}
      <form onSubmit={handleAddUnit} className="pg-card space-y-2.5">
        <p className="font-bold text-slate-900">Add Room / Facility to Floor</p>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={targetBuildingId}
            onChange={(e) => setTargetBuildingId(e.target.value)}
            className="pg-input"
          >
            {data.buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select
            value={effectiveFloorId}
            onChange={(e) => setTargetFloorId(e.target.value)}
            className="pg-input"
          >
            {floorsForSelected.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            value={unitNumber}
            onChange={(e) => setUnitNumber(e.target.value)}
            placeholder="Unit # (401)"
            className="pg-input"
            required
          />
          <input
            type="text"
            value={unitName}
            onChange={(e) => setUnitName(e.target.value)}
            placeholder="Room 401"
            className="pg-input col-span-2"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            value={unitType}
            onChange={(e) => setUnitType(e.target.value)}
            className="pg-input"
          >
            <option value="RENTABLE">Rentable Room</option>
            <option value="DINING">Dining Space</option>
            <option value="KITCHEN">Kitchen Space</option>
            <option value="UTILITY">Utility Room</option>
            <option value="STAFF_ROOM">Staff Room</option>
          </select>
          {unitType === 'RENTABLE' && (
            <select
              value={sharingCap}
              onChange={(e) => setSharingCap(e.target.value)}
              className="pg-input"
            >
              <option value="1">1-Sharing</option>
              <option value="2">2-Sharing</option>
              <option value="3">3-Sharing</option>
              <option value="4">4-Sharing</option>
            </select>
          )}
        </div>

        <button type="submit" disabled={busy || !effectiveFloorId} className="pg-btn-primary">
          <Plus className="h-4 w-4" /> Add Room / Space
        </button>
      </form>

      {/* Admin DDL Schema Migration */}
      <form onSubmit={handleRunDDL} className="pg-card space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-bold text-slate-900">
            <Database className="h-4 w-4 text-indigo-700" /> Schema Migration (DDL)
          </span>
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-bold text-indigo-800">
            v{schemaVersion}
          </span>
        </div>
        <input
          type="text"
          value={ddlDesc}
          onChange={(e) => setDdlDesc(e.target.value)}
          placeholder="Migration description (e.g., Add parking_slot column)"
          className="pg-input"
        />
        <textarea
          rows={2}
          value={ddlSql}
          onChange={(e) => setDdlSql(e.target.value)}
          placeholder="ALTER TABLE tenants ADD COLUMN vehicle_no TEXT DEFAULT '';"
          className="w-full rounded-xl border border-slate-300 p-2.5 font-mono text-xs focus:border-teal-600 focus:outline-none"
          required
        />
        <button type="submit" disabled={busy} className="pg-btn-secondary w-full border-indigo-200 text-indigo-800">
          Push Schema Change to All Devices
        </button>
      </form>

      {statusMsg && (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 font-semibold text-emerald-800">
          {statusMsg}
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700">{error}</p>
      )}
    </div>
  );
}