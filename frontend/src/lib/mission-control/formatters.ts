const idrFormatter = new Intl.NumberFormat("id-ID");

const SKU_DISPLAY_NAMES: Record<string, string> = {
  "RICE-5KG": "Rice 5 kg",
  "OIL-2L": "Cooking oil 2 L",
  "SUGAR-1KG": "Sugar 1 kg",
};

export function formatNumber(value: number): string {
  return idrFormatter.format(value);
}

export function formatIdr(amount: number): string {
  return `Rp ${idrFormatter.format(amount)}`;
}

export function formatShortMillions(amount: number): string {
  const millions = amount / 1_000_000;
  const formatted = new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: millions % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 2,
  }).format(millions);
  return `Rp ${formatted} jt`;
}

export function formatFingerprint(hash?: string): string {
  if (!hash) return "pending...";
  const clean = hash.replace(/^sha256:/, "");
  if (clean.length <= 16) return clean;
  return `${clean.slice(0, 8)}...${clean.slice(-6)}`;
}

export function formatItemDisplayName(sku: string): string {
  return SKU_DISPLAY_NAMES[sku] ?? sku;
}

export function formatDuration(ms?: number, fallback = ""): string {
  if (ms === undefined) return fallback;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms} ms`;
}

export function formatTime(isoTs: string): string {
  try {
    return new Date(isoTs).toTimeString().slice(0, 8);
  } catch {
    return "--:--:--";
  }
}
