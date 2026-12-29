/**
 * A study day runs from 04:00 to 04:00 on the device's clock, as in Anki, so a
 * late-night session still counts as the evening's and a card reviewed just
 * before midnight is not offered again minutes later.
 */
const DAY_START_HOUR = 4;

/** Local midnight of the calendar date whose study day `now` falls in. */
function studyDateOf(now: Date): Date {
  const daysBack = now.getHours() < DAY_START_HOUR ? 1 : 0;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack);
}

/** The study day `now` falls in, as YYYY-MM-DD. */
export function studyDayString(now: Date = new Date()): string {
  const date = studyDateOf(now);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** When the study day `now` falls in began. */
export function startOfStudyDay(now: Date = new Date()): Date {
  const date = studyDateOf(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), DAY_START_HOUR);
}

/** When the study day after the one `now` falls in begins. */
export function startOfNextStudyDay(now: Date = new Date()): Date {
  const date = studyDateOf(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, DAY_START_HOUR);
}
