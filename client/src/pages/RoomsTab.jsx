import React, { useMemo, useState } from 'react';
import { RoomCard } from '../components/RoomCard.jsx';
import { UtilitySpaceCard } from '../components/UtilitySpaceCard.jsx';
import { CheckInModal } from '../components/CheckInModal.jsx';
import { BedDetailModal } from '../components/BedDetailModal.jsx';
import { EditRoomSharingModal, EditUtilityModal } from '../components/RoomEditModal.jsx';

/**
 * Visual Floor & Room Map with Building/Floor filters, color-coded bed slots,
 * non-rentable utility spaces, and Admin-only sharing/rate configuration.
 * @param {object} props
 * @param {object} props.data
 * @param {'ADMIN'|'STAFF'} props.role
 */
export function RoomsTab({ data, role }) {
  const isAdmin = role === 'ADMIN';
  const [selectedBuildingId, setSelectedBuildingId] = useState(data.buildings[0]?.id || '');
  const [selectedFloorId, setSelectedFloorId] = useState('ALL');
  const [checkInTarget, setCheckInTarget] = useState(null);
  const [detailTarget, setDetailTarget] = useState(null);
  const [editUnitTarget, setEditUnitTarget] = useState(null);
  const [editUtilityTarget, setEditUtilityTarget] = useState(null);

  const activeBuildingId = selectedBuildingId || data.buildings[0]?.id || '';

  const floorsForBuilding = useMemo(
    () => data.floors.filter((f) => f.building_id === activeBuildingId),
    [data.floors, activeBuildingId]
  );

  const unitsByFloor = useMemo(() => {
    return floorsForBuilding
      .filter((fl) => selectedFloorId === 'ALL' || fl.id === selectedFloorId)
      .map((fl) => ({
        floor: fl,
        units: data.units.filter((u) => u.building_id === activeBuildingId && u.floor_id === fl.id)
      }))
      .filter((g) => g.units.length > 0);
  }, [floorsForBuilding, data.units, activeBuildingId, selectedFloorId]);

  return (
    <div className="space-y-4">
      <div className="pg-card space-y-2.5">
        {data.buildings.length > 1 && (
          <select
            value={activeBuildingId}
            onChange={(e) => {
              setSelectedBuildingId(e.target.value);
              setSelectedFloorId('ALL');
            }}
            className="pg-input font-semibold"
          >
            {data.buildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}

        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedFloorId('ALL')}
            className={`tap-target shrink-0 rounded-xl px-3.5 text-xs font-bold transition ${
              selectedFloorId === 'ALL'
                ? 'bg-teal-700 text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            All Floors
          </button>
          {floorsForBuilding.map((fl) => (
            <button
              key={fl.id}
              type="button"
              onClick={() => setSelectedFloorId(fl.id)}
              className={`tap-target shrink-0 rounded-xl px-3.5 text-xs font-bold transition ${
                selectedFloorId === fl.id
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {fl.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Vacant
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-700" /> Monthly
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Daily Guest
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" /> Reserved
          </span>
        </div>
      </div>

      {unitsByFloor.map(({ floor, units }) => (
        <section key={floor.id} className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-extrabold text-slate-800">{floor.name}</h2>
            <span className="text-xs font-semibold text-slate-500">
              {units.filter((u) => Number(u.is_rentable) === 1).length} Rentable
            </span>
          </div>

          <div className="space-y-2.5">
            {units.map((unit) =>
              Number(unit.is_rentable) === 0 ? (
                <UtilitySpaceCard
                  key={unit.id}
                  unit={unit}
                  isAdmin={isAdmin}
                  onEdit={setEditUtilityTarget}
                />
              ) : (
                <RoomCard
                  key={unit.id}
                  unit={unit}
                  beds={data.bedsByUnitId[unit.id] || []}
                  bedStatusById={data.bedStatusById}
                  isAdmin={isAdmin}
                  onSelectVacantBed={(u, bed, bs) =>
                    setCheckInTarget({
                      unit: u,
                      bed,
                      bedStatus: bs,
                      mode: bs?.canBookMonthlyNow ? 'MONTHLY' : 'DAILY'
                    })
                  }
                  onSelectOccupiedBed={(u, bed, bs) =>
                    setDetailTarget({ unit: u, bed, bedStatus: bs })
                  }
                  onEditUnit={setEditUnitTarget}
                />
              )
            )}
          </div>
        </section>
      ))}

      {checkInTarget && (
        <CheckInModal
          open
          onClose={() => setCheckInTarget(null)}
          mode={checkInTarget.mode}
          unit={checkInTarget.unit}
          bed={checkInTarget.bed}
          bedStatus={checkInTarget.bedStatus}
          data={data}
          role={role}
        />
      )}

      {detailTarget && (
        <BedDetailModal
          open
          onClose={() => setDetailTarget(null)}
          unit={detailTarget.unit}
          bed={detailTarget.bed}
          bedStatus={detailTarget.bedStatus}
          data={data}
          role={role}
        />
      )}

      {editUnitTarget && isAdmin && (
        <EditRoomSharingModal
          unit={editUnitTarget}
          beds={data.bedsByUnitId[editUnitTarget.id] || []}
          activeStays={data.stays.filter(
            (s) => s.unit_id === editUnitTarget.id && s.status === 'ACTIVE'
          )}
          reservedBookings={data.bookings.filter(
            (b) => b.unit_id === editUnitTarget.id && b.status === 'RESERVED'
          )}
          role={role}
          onClose={() => setEditUnitTarget(null)}
        />
      )}

      {editUtilityTarget && isAdmin && (
        <EditUtilityModal
          unit={editUtilityTarget}
          role={role}
          onClose={() => setEditUtilityTarget(null)}
        />
      )}
    </div>
  );
}