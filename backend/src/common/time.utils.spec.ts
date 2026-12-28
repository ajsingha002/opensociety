import {
  addDaysToDateKey,
  buildSocietyDateTime,
  getSocietyDateKey,
  getSocietyDayOfWeek,
  getSocietyDayRange,
  getSocietyTimeHHMM,
  getSocietyWeekRange,
  hhmmToMinutes,
} from './time.utils';

describe('time.utils (Asia/Kolkata)', () => {
  const tz = 'Asia/Kolkata';

  it('converts society wall-clock time to exact UTC instant', () => {
    // 2026-04-20 19:00 IST == 2026-04-20 13:30 UTC
    const dt = buildSocietyDateTime('2026-04-20', '19:00', tz);
    expect(dt.toISOString()).toBe('2026-04-20T13:30:00.000Z');
    expect(getSocietyDateKey(dt, tz)).toBe('2026-04-20');
    expect(getSocietyTimeHHMM(dt, tz)).toBe('19:00');
  });

  it('computes accurate IST day range across UTC midnight boundary', () => {
    const { start, end } = getSocietyDayRange('2026-04-20', tz);
    expect(start.toISOString()).toBe('2026-04-19T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-04-20T18:29:59.999Z');
  });

  it('computes Monday-Sunday week range and day-of-week correctly', () => {
    // 2026-04-19 is a Sunday in IST
    const sundayIst = buildSocietyDateTime('2026-04-19', '10:00', tz);
    expect(getSocietyDayOfWeek(sundayIst, tz)).toBe(0);

    const { start, end } = getSocietyWeekRange(sundayIst, tz);
    expect(getSocietyDateKey(start, tz)).toBe('2026-04-13'); // Monday
    expect(getSocietyDateKey(end, tz)).toBe('2026-04-19'); // Sunday
  });

  it('shifts date keys across month boundaries and converts HH:mm to minutes', () => {
    expect(addDaysToDateKey('2026-05-01', -1)).toBe('2026-04-30');
    expect(hhmmToMinutes('13:30')).toBe(810);
  });
});
