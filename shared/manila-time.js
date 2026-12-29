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
