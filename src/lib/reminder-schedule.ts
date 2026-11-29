const MINUTE_MS = 60_000;

function isReminderOffset(minutes: number) {
  return Number.isFinite(minutes) && minutes >= 0;
}

export function planReminderTimes(startAt: Date, offsetsMinutes: readonly number[], now: Date) {
  const earliest = now.getTime() - MINUTE_MS;
  return Array.from(new Set(offsetsMinutes.filter(isReminderOffset)))
    .sort((a, b) => b - a)
    .map((offsetMinutes) => ({
      offsetMinutes,
      scheduledFor: new Date(startAt.getTime() - offsetMinutes * MINUTE_MS),
    }))
    .filter(({ scheduledFor }) => scheduledFor.getTime() > earliest);
}

export function planAssistantAppointmentOffsets(startAt: Date, preferredOffsets: readonly number[], now: Date) {
  const fallbackAtStart = startAt.getTime() > now.getTime()
    && preferredOffsets.some(isReminderOffset)
    && planReminderTimes(startAt, preferredOffsets, now).length === 0;
  return {
    offsetsMinutes: fallbackAtStart ? [...preferredOffsets, 0] : [...preferredOffsets],
    fallbackAtStart,
  };
}
