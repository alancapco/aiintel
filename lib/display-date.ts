const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_INDEX: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

type CalendarDate = { year: number; month: number; day: number };

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function formatCalendarDate(date: CalendarDate) {
  return `${pad(date.day)} ${MONTHS[date.month]}`;
}

function parseCalendarDate(value: string): CalendarDate | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const isoDate = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/);
  if (isoDate) {
    return { year: Number(isoDate[1]), month: Number(isoDate[2]) - 1, day: Number(isoDate[3]) };
  }

  const dayMonthYear = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dayMonthYear) {
    const month = MONTH_INDEX[dayMonthYear[2].toLowerCase()];
    if (month != null) return { year: Number(dayMonthYear[3]), month, day: Number(dayMonthYear[1]) };
  }

  const monthDayYear = trimmed.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (monthDayYear) {
    const month = MONTH_INDEX[monthDayYear[1].toLowerCase()];
    if (month != null) return { year: Number(monthDayYear[3]), month, day: Number(monthDayYear[2]) };
  }

  const slash = trimmed.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (slash) {
    const first = Number(slash[1]);
    const second = Number(slash[2]);
    const year = Number(slash[3]);
    // Prefer day-first for HK/SG regulatory sources when unambiguous.
    if (first > 12) return { year, month: second - 1, day: first };
    if (second > 12) return { year, month: first - 1, day: second };
    return { year, month: second - 1, day: first };
  }

  return null;
}

/** Format a publication timestamp the same on server and client (no local TZ). */
export function formatUtcDate(value: string | null | undefined, withTime = false) {
  if (!value) return withTime ? "Awaiting first sync" : "Today";

  const calendar = parseCalendarDate(value);
  if (calendar && !withTime) return formatCalendarDate(calendar);

  // Prefer explicit UTC / offset ISO values so Node and browsers agree.
  const normalized = /([zZ]|[+-]\d{2}:?\d{2})$/.test(value.trim())
    ? value.trim()
    : calendar
      ? `${calendar.year}-${pad(calendar.month + 1)}-${pad(calendar.day)}T00:00:00.000Z`
      : value.trim().includes("T")
        ? `${value.trim()}Z`
        : value.trim();

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    if (calendar) return withTime ? `${formatCalendarDate(calendar)} ${calendar.year}` : formatCalendarDate(calendar);
    return withTime ? "Unknown snapshot time" : "Unknown";
  }

  const day = pad(date.getUTCDate());
  const month = MONTHS[date.getUTCMonth()];
  if (!withTime) return `${day} ${month}`;
  return `${day} ${month} ${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`;
}

/** Store ambiguous Firecrawl dates as YYYY-MM-DD to keep SSR and client identical. */
export function normalizePublishedAt(value: string | null | undefined) {
  if (!value) return null;
  const calendar = parseCalendarDate(value);
  if (calendar) return `${calendar.year}-${pad(calendar.month + 1)}-${pad(calendar.day)}`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.trim() || null;
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}
