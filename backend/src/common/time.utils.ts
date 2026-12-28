export const DEFAULT_SOCIETY_TIMEZONE = 'Asia/Kolkata';

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function getSocietyTimezone(): string {
  return process.env.SOCIETY_TIMEZONE || DEFAULT_SOCIETY_TIMEZONE;
}

export function getZonedParts(
  date: Date,
  timeZone = getSocietyTimezone(),
): ZonedDateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);

  const rawHour = read('hour');
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: read('minute'),
    second: read('second'),
  };
}

function getTimeZoneOffsetMs(utcDate: Date, timeZone: string): number {
  const p = getZonedParts(utcDate, timeZone);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  const truncatedUtc = Math.floor(utcDate.getTime() / 1000) * 1000;
  return asUtc - truncatedUtc;
}

export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
  ms = 0,
  timeZone = getSocietyTimezone(),
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const offset1 = getTimeZoneOffsetMs(new Date(guess), timeZone);
  const adjusted = guess - offset1;
  const offset2 = getTimeZoneOffsetMs(new Date(adjusted), timeZone);
  return new Date(guess - offset2);
}

export function parseDateKey(dateKey: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid date key: ${dateKey}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function formatDateKey(
  year: number,
  month: number,
  day: number,
): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getSocietyDateKey(
  date: Date,
  timeZone = getSocietyTimezone(),
): string {
  const p = getZonedParts(date, timeZone);
  return formatDateKey(p.year, p.month, p.day);
}

export function getSocietyTimeHHMM(
  date: Date,
  timeZone = getSocietyTimezone(),
): string {
  const p = getZonedParts(date, timeZone);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export function getSocietyDayOfWeek(
  date: Date,
  timeZone = getSocietyTimezone(),
): number {
  const p = getZonedParts(date, timeZone);
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatDateKey(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
}

export function buildSocietyDateTime(
  dateKey: string,
  hhmm: string,
  timeZone = getSocietyTimezone(),
): Date {
  const { year, month, day } = parseDateKey(dateKey);
  const [hour, minute] = hhmm.split(':').map(Number);
  return zonedTimeToUtc(year, month, day, hour, minute, 0, 0, timeZone);
}

export function getSocietyDayRange(
  dateOrKey: Date | string,
  timeZone = getSocietyTimezone(),
): { start: Date; end: Date; dateKey: string } {
  const dateKey =
    typeof dateOrKey === 'string'
      ? dateOrKey
      : getSocietyDateKey(dateOrKey, timeZone);
  const { year, month, day } = parseDateKey(dateKey);
  return {
    dateKey,
    start: zonedTimeToUtc(year, month, day, 0, 0, 0, 0, timeZone),
    end: zonedTimeToUtc(year, month, day, 23, 59, 59, 999, timeZone),
  };
}

export function getSocietyWeekRange(
  date: Date,
  timeZone = getSocietyTimezone(),
): { start: Date; end: Date } {
  const dateKey = getSocietyDateKey(date, timeZone);
  const dow = getSocietyDayOfWeek(date, timeZone);
  const diffToMonday = (dow + 6) % 7;
  const mondayKey = addDaysToDateKey(dateKey, -diffToMonday);
  const sundayKey = addDaysToDateKey(mondayKey, 6);
  return {
    start: getSocietyDayRange(mondayKey, timeZone).start,
    end: getSocietyDayRange(sundayKey, timeZone).end,
  };
}

export function getSocietyMonthRange(
  date: Date,
  timeZone = getSocietyTimezone(),
): { start: Date; end: Date } {
  const p = getZonedParts(date, timeZone);
  const lastDay = new Date(Date.UTC(p.year, p.month, 0)).getUTCDate();
  return {
    start: zonedTimeToUtc(p.year, p.month, 1, 0, 0, 0, 0, timeZone),
    end: zonedTimeToUtc(p.year, p.month, lastDay, 23, 59, 59, 999, timeZone),
  };
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
