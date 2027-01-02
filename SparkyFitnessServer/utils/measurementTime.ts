import { isDayString, localDateTimeToUtc } from '@workspace/shared';
import { z } from 'zod';

const instant = z.iso.datetime({ offset: true });

// Only trust an explicit instant. The general health parser also accepts a day
// and may synthesize midnight for it, which would beat every real weigh-in.
export function measurementTime(value: unknown): Date | undefined {
  const parsed = instant.safeParse(value);
  if (!parsed.success) return undefined;
  const date = new Date(parsed.data);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

// Some providers only supply a local clock. Resolve it in the profile zone
// using the offset on that date, not the offset when the sync runs.
export function localMeasurementTime(
  day: string,
  clock: unknown,
  zone: string
) {
  if (typeof clock !== 'string' || !isDayString(day)) return undefined;
  const parts =
    /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?$/.exec(clock);
  if (!parts) return undefined;
  const time = localDateTimeToUtc(day + 'T' + clock, zone);
  time.setUTCSeconds(
    Number(parts[3] ?? 0),
    Number((parts[4] ?? '').padEnd(3, '0'))
  );
  return time;
}
