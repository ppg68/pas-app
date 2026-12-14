-- pas_0066: le fatture collegate a un IR sono leggibili da chi usa il PAS (come le richieste).
-- Prima le vedeva solo chi ha accesso Contracts: il Budget Holder non trovava la fattura e non poteva
-- preparare l'autorizzazione di pagamento (IR 34/IT). Inserimento e modifica restano a Contracts.
drop policy if exists "member reads invoices of requests" on pas.invoices;
create policy "member reads invoices of requests" on pas.invoices for select to authenticated
  using (request_id is not null and pas.is_member(auth.uid()));
