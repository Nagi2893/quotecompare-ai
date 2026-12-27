export function fmtMoney(val: number | null | undefined, currency = 'INR', decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const num = Number(val);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(num);
  } catch {
    return `${currency} ${num.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
  }
}

export function fmtCompact(val: number | null | undefined, currency = 'INR'): string {
  if (val === null || val === undefined) return '—';
  const num = Number(val);
  if (currency === 'INR') {
    if (Math.abs(num) >= 1e7) return `₹${(num / 1e7).toFixed(2)} Cr`;
    if (Math.abs(num) >= 1e5) return `₹${(num / 1e5).toFixed(2)} L`;
  } else {
    if (Math.abs(num) >= 1e6) return `${currency} ${(num / 1e6).toFixed(2)}M`;
    if (Math.abs(num) >= 1e3) return `${currency} ${(num / 1e3).toFixed(1)}K`;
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

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function humanize(code?: string | null): string {
  if (!code) return '—';
  return code
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
