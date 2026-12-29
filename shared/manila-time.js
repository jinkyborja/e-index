const timeZone = 'Asia/Manila';

// YYYY-MM-DD, matching date inputs and saved attendance dates.
export function manilaDate(value = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(value).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isCalendarDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function manilaTime(value = new Date()) {
  return value.toLocaleTimeString('en-US', { timeZone, hour: '2-digit', minute: '2-digit' });
}

export function manilaDateTime(value) {
  return new Date(value).toLocaleString('en-US', {
    timeZone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit'
  });
}

export function manilaGreeting(value = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(value));
  if (hour < 12) return 'Good Morning';
  return hour < 18 ? 'Good Afternoon' : 'Good Evening';
}

const ACADEMIC_YEAR_START_MONTH = 6;

export function academicYear(value = new Date()) {
  const [year, month] = manilaDate(value).split('-').map(Number);
  const start = month >= ACADEMIC_YEAR_START_MONTH ? year : year - 1;
  return `${start}-${start + 1}`;
}
