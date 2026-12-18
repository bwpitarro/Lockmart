export function flattenJson(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenJson(v as Record<string, unknown>, `${prefix}${k}.`));
    } else {
      out[`${prefix}${k}`] = Array.isArray(v) ? JSON.stringify(v) : String(v);
    }
  }
  return out;
}

export function rowsToCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '';
  const flat = rows.map((r) => flattenJson(r));
  const headers = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  const escape = (s: string) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
  return [
    headers.map(escape).join(','),
    ...flat.map((r) => headers.map((h) => escape(r[h] ?? '')).join(',')),
  ].join('\n');
}

export function downloadCsv(rows: Array<Record<string, unknown>>, filename: string): void {
  const csv = rowsToCsv(rows);
  if (!csv) return;
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
