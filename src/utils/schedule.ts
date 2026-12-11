function partsInTimezone(
  date: Date,
  timeZone: string
): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function getMonthGridDates(month: Date): Date[] {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  firstDay.setDate(firstDay.getDate() - firstDay.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(firstDay);
    date.setDate(firstDay.getDate() + index);
    return date;
  });
}

export function getScheduleQueryBounds(month: Date): { from: string; to: string } {
  const from = new Date(month.getFullYear(), month.getMonth(), 1);
  from.setDate(from.getDate() - 1);
  const to = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  to.setDate(to.getDate() + 1);
  return { from: formatDateKey(from), to: formatDateKey(to) };
}

export function dateKeyInTimezone(value: string, timeZone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const { year, month, day } = partsInTimezone(new Date(value), timeZone);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function dateTimeLocalValue(value: string, timeZone: string): string {
  const { year, month, day, hour, minute } = partsInTimezone(new Date(value), timeZone);
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

export function dateTimeLocalToUtc(value: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const desired = {
    year: Number(yearText),
    month: Number(monthText),
    day: Number(dayText),
    hour: Number(hourText),
    minute: Number(minuteText),
  };
  const desiredAsUtc = Date.UTC(
    desired.year,
    desired.month - 1,
    desired.day,
    desired.hour,
    desired.minute
  );
  if (
    !Number.isFinite(desiredAsUtc) ||
    new Date(desiredAsUtc).getUTCFullYear() !== desired.year ||
    new Date(desiredAsUtc).getUTCMonth() + 1 !== desired.month ||
    new Date(desiredAsUtc).getUTCDate() !== desired.day ||
    desired.hour > 23 ||
    desired.minute > 59
  ) {
    return null;
  }

  let timestamp = desiredAsUtc;
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const actual = partsInTimezone(new Date(timestamp), timeZone);
      const actualAsUtc = Date.UTC(
        actual.year,
        actual.month - 1,
        actual.day,
        actual.hour,
        actual.minute
      );
      const next = desiredAsUtc - (actualAsUtc - timestamp);
      if (next === timestamp) break;
      timestamp = next;
    }
    const resolved = partsInTimezone(new Date(timestamp), timeZone);
    if (
      resolved.year !== desired.year ||
      resolved.month !== desired.month ||
      resolved.day !== desired.day ||
      resolved.hour !== desired.hour ||
      resolved.minute !== desired.minute
    ) {
      return null;
    }
  } catch {
    return null;
  }
  return new Date(timestamp).toISOString();
}

export function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

export function shiftMonth(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}
