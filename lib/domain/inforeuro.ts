// InforEuro monthly accounting rate of the European Commission (foreign units per 1 EUR). Rates of a month are kept
// in memory. Used by the expense reports (rate of the receipt date) and by the country requests (rate of today).

type Month = { rates: Record<string, number>; at: number };
const cache = new Map<string, Month>();
const TTL = 6 * 3600 * 1000;

async function monthRates(year: number, month: number): Promise<Record<string, number> | null> {
  const key = `${year}-${month}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.rates;
  const res = await fetch(`https://ec.europa.eu/budg/inforeuro/api/public/monthly-rates?year=${year}&month=${month}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  const list = (await res.json()) as { isoA3Code: string; value: number }[];
  if (!Array.isArray(list) || list.length === 0) return null;
  const rates: Record<string, number> = {};
  for (const x of list) if (x.isoA3Code && typeof x.value === "number") rates[x.isoA3Code] = x.value;
  cache.set(key, { rates, at: Date.now() });
  return rates;
}

/** Rates of the month, or of the latest published one before it. */
export async function latestRates(
  year: number,
  month: number
): Promise<{ rates: Record<string, number>; year: number; month: number } | null> {
  for (let tries = 0; tries < 3; tries++) {
    const rates = await monthRates(year, month);
    if (rates) return { rates, year, month };
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return null;
}

/** EUR value of an amount at today's rate, or null when InforEuro cannot tell. */
export async function eurValue(amount: number, currency: string): Promise<number | null> {
  if (currency === "EUR") return amount;
  try {
    const now = new Date();
    const found = await latestRates(now.getFullYear(), now.getMonth() + 1);
    const rate = found?.rates[currency];
    return rate ? Math.round((amount / rate) * 100) / 100 : null;
  } catch {
    return null;
  }
}
