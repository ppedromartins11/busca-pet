begin;

-- Limites por conta contra publicação em massa. Só valem para chamadas
-- autenticadas; rotinas de manutenção e o fluxo de visitante têm regras próprias.
create index occurrences_reporter_created_idx on public.occurrences(reporter_id, created_at desc);
drop index public.occurrences_reporter_id_idx;
create index sightings_reporter_created_idx on public.sightings(reporter_id, created_at desc)
  where reporter_id is not null;

create function buscapet_private.limit_occurrence_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_hour bigint;
  v_day bigint;
begin
  if auth.uid() is null then return new; end if;
  -- Serializa por conta para que abas simultâneas não ultrapassem o limite.
  perform pg_catalog.pg_advisory_xact_lock(880042314, pg_catalog.hashtext(new.reporter_id::text));
  select count(*) filter (where o.created_at > pg_catalog.now() - interval '1 hour'), count(*)
    into v_hour, v_day from public.occurrences o
    where o.reporter_id = new.reporter_id and o.created_at > pg_catalog.now() - interval '24 hours';
  if v_hour >= 5 or v_day >= 10 then
    raise exception 'occurrence rate limit exceeded' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create function buscapet_private.limit_sighting_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_hour bigint;
  v_day bigint;
begin
  if auth.uid() is null or new.reporter_id is null then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(880042315, pg_catalog.hashtext(new.reporter_id::text));
  select count(*) filter (where s.created_at > pg_catalog.now() - interval '1 hour'), count(*)
    into v_hour, v_day from public.sightings s
    where s.reporter_id = new.reporter_id and s.created_at > pg_catalog.now() - interval '24 hours';
  if v_hour >= 10 or v_day >= 30 then
    raise exception 'sighting rate limit exceeded' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function buscapet_private.limit_occurrence_rate(), buscapet_private.limit_sighting_rate()
  from public, anon, authenticated;
create trigger occurrences_rate_limit before insert on public.occurrences
  for each row execute function buscapet_private.limit_occurrence_rate();
create trigger sightings_rate_limit before insert on public.sightings
  for each row execute function buscapet_private.limit_sighting_rate();

-- Um animal encontrado ativo sempre tem contato, inclusive depois de reaberto.
create or replace function buscapet_private.set_occurrence_status(
  p_occurrence uuid, p_status public.occurrence_status
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_type public.occurrence_type;
begin
  if not buscapet_private.is_active(auth.uid()) then
    raise exception 'not authorized' using errcode = '42501'; end if;
  -- O mesmo bloqueio de linha é usado ao alterar o contato.
  select o.type into v_type from public.occurrences o
    where o.id = p_occurrence and o.reporter_id = auth.uid() for update;
  if p_status = 'active' and v_type = 'found' and not exists (
    select 1 from buscapet_private.occurrence_contacts c where c.occurrence_id = p_occurrence
  ) then
    raise exception 'active found occurrence requires contact' using errcode = '23514';
  end if;
  update public.occurrences set status = p_status,
    resolved_at = case when p_status = 'active' then null else now() end
    where id = p_occurrence and reporter_id = auth.uid()
      and visibility <> 'under_review'
      and ((status = 'active' and p_status in ('located', 'reunited', 'closed'))
        or (status <> 'active' and p_status = 'active'));
  if not found then raise exception 'invalid occurrence transition'; end if;
end;
$$;

-- O contato só é entregue enquanto a conta que o publicou estiver ativa.
create or replace function buscapet_private.get_occurrence_contact_v2(p_occurrence uuid)
returns text language sql stable security definer set search_path = '' as $$
  select c.whatsapp from buscapet_private.occurrence_contacts c
  join public.occurrences o on o.id = c.occurrence_id
  where c.occurrence_id = p_occurrence and auth.uid() is not null
    and buscapet_private.is_active(auth.uid())
    and (o.reporter_id = auth.uid()
      or (o.visibility = 'public' and o.status = 'active' and buscapet_private.is_active(o.reporter_id)));
$$;

commit;
