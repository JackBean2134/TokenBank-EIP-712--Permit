const DECIMALS = 18;
const SCALE = 10n ** BigInt(DECIMALS);

/** Parse a human DGY input string into an 18-decimal bigint. Returns null when invalid. */
export function parseAmountInput(raw: string): bigint | null {
  const normalized = raw.replace(/,/g, '').trim();
  if (!normalized || !/^\d*(\.\d*)?$/.test(normalized)) return null;
  if (normalized === '.' || normalized === '') return null;
  const [wholePart = '0', fractionPart = ''] = normalized.split('.');
  if (fractionPart.length > DECIMALS) return null;
  const whole = wholePart === '' ? 0n : BigInt(wholePart);
  const fraction = BigInt((fractionPart + '0'.repeat(DECIMALS)).slice(0, DECIMALS));
  const value = whole * SCALE + fraction;
  return value > 0n ? value : null;
}

/** Format an 18-decimal bigint for display. `grouped` adds thousands separators. */
export function formatToken(value: bigint, grouped = true): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / SCALE;
  const fractionRaw = (abs % SCALE).toString().padStart(DECIMALS, '0').replace(/0+$/, '');
  const wholeText = grouped ? whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole.toString();
  let fractionText = fractionRaw.slice(0, 4).replace(/0+$/, '');
  if (!fractionText && whole === 0n && abs > 0n) {
    fractionText = fractionRaw.slice(0, 6).replace(/0+$/, '');
  }
  const text = fractionText ? `${wholeText}.${fractionText}` : wholeText;
  return negative ? `-${text}` : text;
}

/** Compact display for KPI / record numbers. */
export function formatTokenCompact(value: bigint): string {
  const text = formatToken(value, true);
  return text;
}

export function formatSignedToken(value: bigint): string {
  if (value === 0n) return '0';
  return `${value > 0n ? '+' : '−'}${formatToken(value < 0n ? -value : value, true)}`;
}

/** Plain numeric text for the amount input (no separators). */
export function formatInputAmount(value: bigint): string {
  if (value === 0n) return '';
  const whole = value / SCALE;
  const fraction = (value % SCALE).toString().padStart(DECIMALS, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function formatEth(value: bigint, digits = 4): string {
  const whole = value / SCALE;
  const fraction = (value % SCALE).toString().padStart(DECIMALS, '0').slice(0, digits);
  return `${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}

export function shortAddress(address?: string): string {
  if (!address) return '—';
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function shortHash(hash?: string): string {
  if (!hash) return '—';
  return `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}

export function formatTimestamp(seconds: number): string {
  const date = new Date(seconds * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDeadline(deadline: string | number | bigint): string {
  const ms = Number(deadline) * 1000;
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatTimeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 5) return '刚刚';
  if (seconds < 60) return `${seconds} 秒前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  return `${Math.floor(seconds / 3600)} 小时前`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}