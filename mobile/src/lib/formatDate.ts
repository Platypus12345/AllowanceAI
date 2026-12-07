// Date and time formatting that is safe on Hermes.
//
// `toLocaleDateString(undefined, { day: 'numeric', month: 'short' })` is the obvious way
// to write all of this and it is not reliable here: Hermes ships a cut-down Intl, and
// the options bag is the part most likely to be ignored. Where it is ignored the output
// silently falls back to a different format -- so a release APK can show something the
// simulator never did. These tables are the boring version that cannot drift.

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** "5 Dec 2026" — the year is always shown, because an undated-looking row from eleven
 *  months ago is exactly the confusion this is meant to prevent. */
export function formatDayMonthYear(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return 'Unknown date';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

/** "2:45 pm" in local time, 12-hour, which is how an Indian bank SMS reads. */
export function formatTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const h24 = d.getHours();
  const suffix = h24 < 12 ? 'am' : 'pm';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad2(d.getMinutes())} ${suffix}`;
}

/** "5 Dec 2026 · 2:45 pm" */
export function formatDateTime(ms: number): string {
  const time = formatTime(ms);
  return time ? `${formatDayMonthYear(ms)} · ${time}` : formatDayMonthYear(ms);
}

/**
 * "Today" / "Yesterday" / "5 Dec 2026", by calendar day rather than by elapsed hours.
 *
 * Comparing `now - then < 24h` calls something at 11pm last night "today" for the first
 * hour of the morning, which is wrong in the one direction that matters here: the whole
 * point of showing a date on a queued SMS is telling recent from old.
 */
export function formatRelativeDay(ms: number, now: number = Date.now()): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return 'Unknown date';
  const n = new Date(now);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round((startOf(n) - startOf(d)) / (24 * 60 * 60 * 1000));
  if (dayDiff === 0) return 'Today';
  if (dayDiff === 1) return 'Yesterday';
  return formatDayMonthYear(ms);
}
