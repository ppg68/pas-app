-- Fuel prices: weeks after 2026-11-02 (Ministry MASE open data, same source as the cron job).
insert into pas.fuel_prices (week_start, petrol, diesel, lpg, methane) values
  ('2026-11-09', 1.995, 2.218, 0.804, 1.883),
  ('2026-11-16', 1.97, 2.21, 0.836, 1.898),
  ('2026-11-23', 1.942, 2.195, 0.845, 1.902),
  ('2026-11-30', 1.928, 2.19, 0.847, 1.903),
  ('2026-12-07', 1.895, 2.171, 0.85, 1.913)
on conflict (week_start) do update set petrol = excluded.petrol, diesel = excluded.diesel, lpg = excluded.lpg, methane = excluded.methane;
