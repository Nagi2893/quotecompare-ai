export function fmtMoney(val: number | null | undefined, currency = 'INR', decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(Number(val));
  } catch {
    return `${currency} ${Number(val).toLocaleString(locale)}`;
  }
}

export function fmtCompact(val: number | null | undefined, currency = 'INR'): string {
  if (val === null || val === undefined) return '—';
  const num = Number(val);
  if (currency === 'INR') {
    if (Math.abs(num) >= 1e7) return `₹${(num / 1e7).toFixed(2)} Cr`;
    if (Math.abs(num) >= 1e5) return `₹${(num / 1e5).toFixed(2)} L`;
  }
  return fmtMoney(num, currency, 0);
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
}

export function humanize(code?: string | null): string {
  if (!code) return '—';
  return code.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
