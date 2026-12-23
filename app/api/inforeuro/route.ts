import { createClient } from "@/lib/supabase/server";
import { latestRates } from "@/lib/domain/inforeuro";

export const dynamic = "force-dynamic";

// InforEuro rate of the month of the receipt date: currency conversion of the expense reports.

export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Not authenticated." }, { status: 401 });

  const u = new URL(req.url);
  const currency = (u.searchParams.get("currency") ?? "").trim().toUpperCase();
  const date = u.searchParams.get("date") ?? "";
  if (!/^[A-Z]{3}$/.test(currency)) return Response.json({ error: "Enter the 3-letter currency code (e.g. USD)." }, { status: 400 });
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
  if (!m) return Response.json({ error: "Enter the date of the receipt first." }, { status: 400 });

  try {
    const found = await latestRates(Number(m[1]), Number(m[2]));
    if (!found) return Response.json({ error: "InforEuro rates not available for that month. Type the rate." }, { status: 404 });
    const rate = found.rates[currency];
    if (!rate) return Response.json({ error: `InforEuro has no rate for ${currency}. Type the rate.` }, { status: 404 });
    return Response.json({ rate, year: found.year, month: found.month });
  } catch {
    return Response.json({ error: "InforEuro did not answer. Type the rate." }, { status: 502 });
  }
}
