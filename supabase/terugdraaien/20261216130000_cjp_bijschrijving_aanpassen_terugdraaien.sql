-- Terugdraaien van migratie 20261216130000_cjp_bijschrijving_aanpassen.
-- Haalt de twee beheerfuncties weg en zet de grootboekbewaking terug zoals in
-- migratie 057 (zonder uitzondering).
begin;

drop function if exists public.wijzig_cjp_aanvraag(uuid, integer, text, text, text, text, text);
drop function if exists public.verwijder_cjp_aanvraag(uuid);
drop function if exists public.cjp_bijschrijving_vrij(public.cjp_parking_requests);

create or replace function public.cjp_credit_onveranderlijk()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;
    raise exception 'Een regel in het CJP-grootboek kan niet worden verwijderd. Herstel een fout met een correctie of terugboeking.';
  end if;
  if new.organization_id is distinct from old.organization_id
     or new.amount_cents is distinct from old.amount_cents
     or new.type is distinct from old.type
     or new.occurred_at is distinct from old.occurred_at
     or new.note is distinct from old.note
     or new.description is distinct from old.description
     or new.external_reference is distinct from old.external_reference
     or new.reverses_transaction_id is distinct from old.reverses_transaction_id then
    raise exception 'Een regel in het CJP-grootboek kan niet worden gewijzigd. Herstel een fout met een correctie of terugboeking.';
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
commit;
