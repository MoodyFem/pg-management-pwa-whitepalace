const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

export function formatINR(amount, withDecimals = false) {
  const num = Number(amount || 0);
  if (Number.isNaN(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: withDecimals ? 2 : 0,
    maximumFractionDigits: withDecimals ? 2 : 0
  }).format(num);
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(isoStr) {
  if (!isoStr) return null;
  const [y, m, d] = String(isoStr).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

export function toISODate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateDisplay(isoStr) {
  const d = parseISODate(isoStr);
  if (!d) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${mon} ${year}`;
}

export function formatShortDate(isoStr) {
  const d = parseISODate(isoStr);
  if (!d) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getMonth()];
  return `${day} ${mon}`;
}

export function addDaysISO(isoStr, days) {
  const d = parseISODate(isoStr);
  if (!d) return isoStr;
  d.setDate(d.getDate() + Number(days));
  return toISODate(d);
}

export function diffDaysExclusive(startISO, endISO) {
  const s = parseISODate(startISO);
  const e = parseISODate(endISO);
  if (!s || !e) return 0;
  const ms = e.getTime() - s.getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

export function diffDaysInclusive(startISO, endISO) {
  const diff = diffDaysExclusive(startISO, endISO);
  return diff >= 0 ? diff + 1 : 0;
}

export function daysInMonth(year, monthIndexZeroBased) {
  return new Date(year, monthIndexZeroBased + 1, 0).getDate();
}

export function getCycleDayLabel(cycleDay) {
  const day = Number(cycleDay || 0);
  if (day === 0) return 'Check-in Anniversary';
  const mod100 = day % 100;
  let suffix = 'th';
  if (mod100 < 11 || mod100 > 13) {
    if (day % 10 === 1) suffix = 'st';
    else if (day % 10 === 2) suffix = 'nd';
    else if (day % 10 === 3) suffix = 'rd';
  }
  return `${day}${suffix} of month`;
}