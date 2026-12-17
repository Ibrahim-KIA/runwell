import { invoke } from '@forge/bridge';

// Calls a backend method and unwraps { ok, data, error }.
export async function call(method, payload = {}) {
  const res = await invoke(method, payload);
  if (!res) throw new Error('No response from RunWell.');
  if (!res.ok) throw new Error(res.error || 'Something went wrong.');
  return res.data;
}

export const fmt = {
  num(n, dp = 0) {
    if (n === null || n === undefined || Number.isNaN(n)) return '–';
    return Number(n).toLocaleString(undefined, { maximumFractionDigits: dp, minimumFractionDigits: 0 });
  },
  hours(n) {
    if (n === null || n === undefined) return '–';
    if (n >= 48) return `${fmt.num(n / 24, 0)} days`;
    return `${fmt.num(n, 1)} h`;
  },
  pct(n, dp = 1) {
    return n === null || n === undefined ? '–' : `${fmt.num(n, dp)}%`;
  },
  date(d) {
    if (!d) return '–';
    const dt = new Date(d + 'T00:00:00Z');
    return dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  },
  month(m) {
    const dt = new Date(m + '-01T00:00:00Z');
    return dt.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' });
  },
  days(n) {
    if (n === null || n === undefined) return '';
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n === -1) return '1 day overdue';
    return n < 0 ? `${-n} days overdue` : `in ${n} days`;
  },
};
