begin;

-- Snapshot público mínimo, independente da ficha privada do animal.
create table public.occurrence_animal_details (
  occurrence_id uuid primary key references public.occurrences(id) on delete cascade,
  pet_name text check (char_length(pet_name) between 1 and 80),
  species text not null check (species in ('dog','cat','other','unknown')),
  size text not null check (size in ('small','medium','large','unknown')),
  sex text not null check (sex in ('female','male','unknown')),
  breed text not null default '' check (char_length(breed) <= 120),
  coat_description text not null default '' check (char_length(coat_description) <= 500)
);
alter table public.occurrence_animal_details enable row level security;
revoke all on public.occurrence_animal_details from public, anon, authenticated;
grant select on public.occurrence_animal_details to anon, authenticated;
create policy "read public occurrence details" on public.occurrence_animal_details
for select to anon, authenticated using (
  exists (select 1 from public.public_occurrences o where o.id = occurrence_id)
);
create policy "owner reads occurrence details" on public.occurrence_animal_details
for select to authenticated using (public.occurrence_is_owner(occurrence_id));

-- Não integra a projeção pública de anúncios.
create table buscapet_private.occurrence_contacts (
  occurrence_id uuid primary key references public.occurrences(id) on delete cascade,
  whatsapp text not null check (whatsapp ~ '^55[0-9]{10,11}$'),
  consented_at timestamptz not null default now()
);
alter table buscapet_private.occurrence_contacts enable row level security;
revoke all on buscapet_private.occurrence_contacts from public, anon, authenticated;

create trigger buscapet_maintenance_write before insert or update or delete or truncate
on public.occurrence_animal_details for each statement
execute function buscapet_private.maintenance_reject_write();
create trigger buscapet_maintenance_write before insert or update or delete or truncate
on buscapet_private.occurrence_contacts for each statement
execute function buscapet_private.maintenance_reject_write();

-- Inserção atômica. A identidade não é fornecida pelo cliente.
create function buscapet_private.create_occurrence_v2(
  p_type public.occurrence_type, p_pet_id uuid, p_city text, p_region text,
  p_public_reference text, p_last_seen_at timestamptz, p_description text,
  p_reward_cents integer, p_traits jsonb, p_whatsapp text, p_consent boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_pet public.pets%rowtype;
  v_name text;
  v_species text;
  v_size text;
  v_sex text;
  v_breed text;
  v_coat text;
  v_traits jsonb := coalesce(p_traits, '{}'::jsonb);
  v_phone text := nullif(btrim(p_whatsapp), '');
begin
  if v_actor is null or not buscapet_private.is_active(v_actor) then
    raise exception 'active authenticated account required' using errcode = '42501';
  end if;
  if p_type is null or p_last_seen_at is null
     or p_last_seen_at > now() + interval '1 minute'
     or char_length(coalesce(p_public_reference,'')) > 200
     or p_reward_cents is null or p_reward_cents not between 0 and 100000000
     or p_consent is null
     or (p_consent and (v_phone is null or v_phone !~ '^55[0-9]{10,11}$'))
     or (not p_consent and v_phone is not null) then
    raise exception 'invalid occurrence input' using errcode = '22023';
  end if;
  if p_type = 'lost' then
    if p_pet_id is null then
      raise exception 'lost occurrence requires owned pet' using errcode = '23514';
    end if;
    select * into v_pet from public.pets
      where id = p_pet_id and owner_id = v_actor for share;
    if not found then
      raise exception 'pet not owned by caller' using errcode = '42501';
    end if;
    v_name := v_pet.name;
    v_species := v_pet.species;
    v_size := coalesce(v_pet.size,'unknown');
    v_sex := coalesce(v_pet.sex,'unknown');
    v_breed := coalesce(v_pet.breed,'');
    v_coat := coalesce(v_pet.coat_description,'');
  else
    if p_pet_id is not null or p_reward_cents <> 0 or not p_consent
       or jsonb_typeof(v_traits) <> 'object' then
      raise exception 'invalid found occurrence' using errcode = '23514';
    end if;
    v_species := coalesce(v_traits->>'species','unknown');
    v_size := coalesce(v_traits->>'size','unknown');
    v_sex := coalesce(v_traits->>'sex','unknown');
    v_breed := btrim(coalesce(v_traits->>'breed',''));
    v_coat := btrim(coalesce(v_traits->>'coat_description',''));
  end if;
  insert into public.occurrences
    (reporter_id,pet_id,type,visibility,status,city,region,public_reference,last_seen_at,description,reward_cents)
  values (v_actor,p_pet_id,p_type,'public','active',btrim(p_city),btrim(p_region),
    nullif(btrim(p_public_reference),''),p_last_seen_at,btrim(p_description),p_reward_cents)
  returning id into v_id;
  insert into public.occurrence_animal_details
    (occurrence_id,pet_name,species,size,sex,breed,coat_description)
  values(v_id,v_name,v_species,v_size,v_sex,v_breed,v_coat);
  if p_consent then
    insert into buscapet_private.occurrence_contacts(occurrence_id,whatsapp)
    values(v_id,v_phone);
  end if;
  return v_id;
end;
$$;

create function public.create_occurrence_v2(
  p_type public.occurrence_type, p_pet_id uuid, p_city text, p_region text,
  p_public_reference text, p_last_seen_at timestamptz, p_description text,
  p_reward_cents integer, p_traits jsonb, p_whatsapp text, p_consent boolean
) returns uuid language sql security invoker set search_path = '' as $$
  select buscapet_private.create_occurrence_v2(p_type,p_pet_id,p_city,p_region,
    p_public_reference,p_last_seen_at,p_description,p_reward_cents,p_traits,p_whatsapp,p_consent);
$$;

create function buscapet_private.get_occurrence_contact_v2(p_occurrence uuid)
returns text language sql stable security definer set search_path = '' as $$
  select c.whatsapp from buscapet_private.occurrence_contacts c
  join public.occurrences o on o.id = c.occurrence_id
  where c.occurrence_id = p_occurrence and auth.uid() is not null
    and buscapet_private.is_active(auth.uid())
    and (o.reporter_id = auth.uid() or (o.visibility = 'public' and o.status = 'active'));
$$;
create function public.get_occurrence_contact_v2(p_occurrence uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select buscapet_private.get_occurrence_contact_v2(p_occurrence);
$$;

revoke all on function buscapet_private.create_occurrence_v2(public.occurrence_type,uuid,text,text,text,timestamptz,text,integer,jsonb,text,boolean),
 public.create_occurrence_v2(public.occurrence_type,uuid,text,text,text,timestamptz,text,integer,jsonb,text,boolean),
 buscapet_private.get_occurrence_contact_v2(uuid), public.get_occurrence_contact_v2(uuid)
 from public, anon, authenticated;
grant execute on function buscapet_private.create_occurrence_v2(public.occurrence_type,uuid,text,text,text,timestamptz,text,integer,jsonb,text,boolean),
 public.create_occurrence_v2(public.occurrence_type,uuid,text,text,text,timestamptz,text,integer,jsonb,text,boolean),
 buscapet_private.get_occurrence_contact_v2(uuid), public.get_occurrence_contact_v2(uuid)
 to authenticated;

-- Compatibilidade temporária: impede alterações incompatíveis nas ocorrências
-- com snapshot V2, sem reinterpretar registros legados sem snapshot.
create function buscapet_private.guard_occurrence_v2()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.occurrence_animal_details d where d.occurrence_id = old.id) then
    if new.type is distinct from old.type or new.reporter_id is distinct from old.reporter_id
       or (new.pet_id is not null and new.pet_id is distinct from old.pet_id)
       or (new.type = 'found' and (new.pet_id is not null or new.reward_cents <> 0))
       or new.reward_cents > 100000000
       or new.last_seen_at > now() + interval '1 minute'
       or char_length(coalesce(new.public_reference,'')) > 200 then
      raise exception 'invalid v2 occurrence modification' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function buscapet_private.guard_occurrence_v2() from public, anon, authenticated;
create trigger occurrences_v2_guard before update on public.occurrences
for each row execute function buscapet_private.guard_occurrence_v2();

commit;
