import { addDaysISO, formatDateDisplay, todayISO } from './formatters.js';

/**
 * Evaluates a bed's live availability status and detects conflicts with
 * active stays and upcoming reserved advance bookings.
 */
export function evaluateBedStatus({ bed, activeStay, reservedBookings = [] }) {
  const sortedBookings = [...reservedBookings].sort((a, b) =>
    a.expected_checkin_date.localeCompare(b.expected_checkin_date)
  );
  const nextBooking = sortedBookings[0] || null;

  if (activeStay) {
    return {
      bed,
      occupied: true,
      occupancyType: activeStay.stay_type, // 'MONTHLY' | 'DAILY'
      activeStay,
      nextBooking,
      reservedBookings: sortedBookings,
      canBookMonthlyNow: false,
      canBookDailyNow: false,
      maxDailyCheckoutDate: null
    };
  }

  const today = todayISO();
  const nextCheckin = nextBooking ? nextBooking.expected_checkin_date : null;
  // If an advance booking starts today or earlier, bed is reserved for immediate conversion only
  const blockedTodayByAdvance = Boolean(nextCheckin && nextCheckin <= today);

  return {
    bed,
    occupied: false,
    occupancyType: nextBooking ? 'RESERVED' : 'VACANT',
    activeStay: null,
    nextBooking,
    reservedBookings: sortedBookings,
    canBookMonthlyNow: !nextBooking,
    canBookDailyNow: !blockedTodayByAdvance,
    maxDailyCheckoutDate: nextCheckin // Daily guest must check out on or before this date
  };
}

/**
 * Validates whether a Daily Stay from checkInDate -> checkOutDate is permitted on a bed
 */
export function validateDailyStayAllocation({
  checkInDate,
  checkOutDate,
  activeStay,
  reservedBookings = []
}) {
  if (activeStay) {
    return {
      allowed: false,
      reason: `Bed is currently occupied by ${activeStay.tenant_name || 'an active resident'}.`
    };
  }
  if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
    return {
      allowed: false,
      reason: 'Check-out date must be at least 1 day after check-in date.'
    };
  }

  for (const bk of reservedBookings) {
    if (bk.status !== 'RESERVED' || bk.deleted_at) continue;
    // Clash occurs if daily stay overlaps or extends past the advance booking check-in date
    const bkStart = bk.expected_checkin_date;
    const bkEnd = bk.expected_checkout_date || '9999-12-31';

    if (checkInDate < bkEnd && checkOutDate > bkStart) {
      return {
        allowed: false,
        reason: `Blocked by Advance Booking arriving on ${formatDateDisplay(
          bkStart
        )}. Max allowed daily check-out is ${formatDateDisplay(bkStart)}.`
      };
    }
  }

  return { allowed: true };
}

/**
 * Validates whether a Monthly Check-in can be placed on a bed
 */
export function validateMonthlyCheckIn({ activeStay, reservedBookings = [], convertingBookingId = null }) {
  if (activeStay) {
    return {
      allowed: false,
      reason: `Bed is already occupied (${activeStay.stay_type} stay).`
    };
  }

  const conflicting = reservedBookings.filter(
    (b) => b.status === 'RESERVED' && !b.deleted_at && b.id !== convertingBookingId
  );
  if (conflicting.length > 0) {
    return {
      allowed: false,
      reason: `Bed is reserved for an Advance Booking (${formatDateDisplay(
        conflicting[0].expected_checkin_date
      )}). Convert or cancel that booking first.`
    };
  }

  return { allowed: true };
}

/**
 * Validates whether an Advance Booking can be placed on a bed for expectedCheckIn
 */
export function validateAdvanceBooking({
  bookingType,
  expectedCheckIn,
  expectedCheckOut,
  activeStay,
  reservedBookings = []
}) {
  if (activeStay) {
    if (activeStay.stay_type === 'MONTHLY') {
      // Allow advance booking ONLY if monthly stay has an expected_checkout_date <= expectedCheckIn
      if (!activeStay.expected_checkout_date || activeStay.expected_checkout_date > expectedCheckIn) {
        return {
          allowed: false,
          reason: 'Bed has an active Monthly tenant with no scheduled vacate date before check-in.'
        };
      }
    } else if (activeStay.stay_type === 'DAILY') {
      if (!activeStay.expected_checkout_date || activeStay.expected_checkout_date > expectedCheckIn) {
        return {
          allowed: false,
          reason: `Bed has a Daily Guest until ${formatDateDisplay(
            activeStay.expected_checkout_date
          )}. Advance check-in must be on or after that date.`
        };
      }
    }
  }

  const newEnd = bookingType === 'DAILY' && expectedCheckOut ? expectedCheckOut : '9999-12-31';

  for (const bk of reservedBookings) {
    if (bk.status !== 'RESERVED' || bk.deleted_at) continue;
    const existingEnd =
      bk.booking_type === 'DAILY' && bk.expected_checkout_date
        ? bk.expected_checkout_date
        : '9999-12-31';

    if (expectedCheckIn < existingEnd && newEnd > bk.expected_checkin_date) {
      return {
        allowed: false,
        reason: `Clashes with an existing Advance Booking starting ${formatDateDisplay(
          bk.expected_checkin_date
        )}.`
      };
    }
  }

  return { allowed: true };
}

/**
 * Checks whether Admin can safely change a room's sharing capacity
 */
export function validateSharingCapacityChange({ newCapacity, beds, activeStays, reservedBookings }) {
  const cap = Number(newCapacity);
  if (cap < 1 || cap > 4) {
    return { allowed: false, reason: 'Sharing capacity must be between 1 and 4.' };
  }

  const bedsToDisable = beds.filter((b) => b.bed_index > cap);
  for (const b of bedsToDisable) {
    const occupied = activeStays.some((s) => s.bed_id === b.id && s.status === 'ACTIVE');
    if (occupied) {
      return {
        allowed: false,
        reason: `Cannot reduce to ${cap}-sharing: ${b.bed_label} is currently occupied.`
      };
    }
    const reserved = reservedBookings.some((bk) => bk.bed_id === b.id && bk.status === 'RESERVED');
    if (reserved) {
      return {
        allowed: false,
        reason: `Cannot reduce to ${cap}-sharing: ${b.bed_label} has an active Advance Booking.`
      };
    }
  }

  return { allowed: true };
}

export function getSuggestedDailyDates(maxCheckoutDate) {
  const checkIn = todayISO();
  const defaultOut = addDaysISO(checkIn, 1);
  if (maxCheckoutDate && defaultOut > maxCheckoutDate) {
    return { checkIn, checkOut: maxCheckoutDate, days: 1 };
  }
  return { checkIn, checkOut: defaultOut, days: 1 };
}