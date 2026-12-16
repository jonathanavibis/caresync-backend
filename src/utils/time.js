const DHAKA_TIMEZONE = 'Asia/Dhaka';

/**
 * Returns YYYY-MM-DD in Asia/Dhaka for a given Date.
 */
export function getDhakaDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

/**
 * Converts a YYYY-MM-DD date and HH:mm time in Asia/Dhaka (UTC+06:00) into a UTC Date.
 */
export function dhakaDateTimeToUtc(dateStr, timeStr) {
  return new Date(`${dateStr}T${timeStr}:00+06:00`);
}

/**
 * Adds days to a YYYY-MM-DD string in Asia/Dhaka and returns YYYY-MM-DD.
 */
export function addDaysDhaka(dateStr, days) {
  const base = dhakaDateTimeToUtc(dateStr, '12:00');
  base.setUTCDate(base.getUTCDate() + days);
  return getDhakaDateString(base);
}
