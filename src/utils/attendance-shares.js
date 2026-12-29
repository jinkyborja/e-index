const statuses = [
  { key: 'present', label: 'Present', tone: 'plum', color: '#700e49' },
  { key: 'absent', label: 'Absent', tone: 'rose', color: '#ee8eae' },
  { key: 'late', label: 'Late', tone: 'green', color: '#43aa7c' },
  { key: 'excused', label: 'Excused', tone: 'gray', color: '#d5d2dc' }
];

export function countAttendance(records) {
  return Object.fromEntries(statuses.map(({ key, label }) => [key, records.filter(record => record.status === label).length]));
}

// Whole percentages that always add up to 100 (largest remainders are rounded up).
export function attendanceShares(counts) {
  const total = statuses.reduce((sum, { key }) => sum + counts[key], 0);
  const shares = statuses.map(status => {
    const exact = total ? counts[status.key] / total * 100 : 0;
    return { ...status, count: counts[status.key], exact, percent: Math.floor(exact) };
  });
  const missing = total ? 100 - shares.reduce((sum, share) => sum + share.percent, 0) : 0;
  [...shares]
    .sort((a, b) => (b.exact - b.percent) - (a.exact - a.percent))
    .slice(0, missing)
    .forEach(share => { share.percent += 1; });
  return shares;
}

export function donutStyle(shares) {
  let end = 0;
  const parts = shares.filter(share => share.count).map(share => {
    const start = end;
    end += share.exact;
    return `${share.color} ${start}% ${end}%`;
  });
  return parts.length ? `background:conic-gradient(${parts.join(',')})` : 'background:#d5d2dc';
}
