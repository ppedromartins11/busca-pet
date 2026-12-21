begin;

-- Um arquivo pode ilustrar várias buscas do mesmo animal. A unicidade global
-- impedia reutilizar as fotos em um novo alerta; o vínculo repetido continua
-- proibido dentro do mesmo registro. A exclusão física segue bloqueada.
alter table public.occurrence_photos drop constraint occurrence_photos_storage_path_key;
create unique index occurrence_photos_occurrence_path_idx
  on public.occurrence_photos(occurrence_id, storage_path) where occurrence_id is not null;
create unique index occurrence_photos_sighting_path_idx
  on public.occurrence_photos(sighting_id, storage_path) where sighting_id is not null;
-- Consultado pelas policies de leitura do Storage.
create index occurrence_photos_storage_path_idx on public.occurrence_photos(storage_path);

-- A moderação passa a ver a capa escolhida, e não a foto mais antiga.
create or replace function buscapet_private.admin_list_occurrences(
  p_query text default null,
  p_type text default null,
  p_status text default null,
  p_visibility text default null,
  p_created_from date default null,
  p_created_to date default null,
  p_page integer default 1,
  p_page_size integer default 20
)
returns table(
  occurrence_id uuid,
  occurrence_type text,
  occurrence_status text,
  visibility text,
  city text,
  region text,
  public_reference text,
  last_seen_at timestamptz,
  description text,
  created_at timestamptz,
  pet_name text,
  pet_species text,
  cover_photo_path text,
  total_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_type text := lower(btrim(coalesce(p_type, '')));
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_visibility text := lower(btrim(coalesce(p_visibility, '')));
  v_pattern text;
  v_offset integer;
begin
  if auth.uid() is null or not buscapet_private.is_active(auth.uid()) or not (
    buscapet_private.has_role(auth.uid(), 'moderador'::public.app_role)
    or buscapet_private.has_role(auth.uid(), 'administrador'::public.app_role)
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if char_length(v_query) > 120 then
    raise exception 'search query is too long' using errcode = '22023';
  end if;
  if v_type not in ('', 'all', 'lost', 'found')
     or v_status not in ('', 'all', 'active', 'located', 'reunited', 'closed')
     or v_visibility not in ('', 'all', 'public', 'under_review') then
    raise exception 'invalid occurrence filter' using errcode = '22023';
  end if;
  if p_created_from is not null and p_created_to is not null
     and p_created_from > p_created_to then
    raise exception 'invalid occurrence date range' using errcode = '22023';
  end if;
  if p_page is null or p_page < 1 or p_page > 100000
     or p_page_size is null or p_page_size < 1 or p_page_size > 50 then
    raise exception 'invalid pagination' using errcode = '22023';
  end if;

  v_pattern := '%' || replace(replace(replace(lower(v_query), chr(92), chr(92) || chr(92)), '%', chr(92) || '%'), '_', chr(92) || '_') || '%';
  v_offset := (p_page - 1) * p_page_size;
  return query
  with filtered as (
    select
      occurrence.id,
      occurrence.type::text,
      occurrence.status::text,
      occurrence.visibility::text,
      occurrence.city,
      occurrence.region,
      occurrence.public_reference,
      occurrence.last_seen_at,
      occurrence.description,
      occurrence.created_at,
      pet.name,
      pet.species::text,
      (select photo.storage_path
       from public.occurrence_photos photo
       where photo.occurrence_id = occurrence.id
       order by photo.is_cover desc, photo.created_at, photo.id
       limit 1) as cover_photo_path
    from public.occurrences occurrence
    left join public.pets pet on pet.id = occurrence.pet_id
    where occurrence.visibility in ('public'::public.occurrence_visibility,
      'under_review'::public.occurrence_visibility)
      and occurrence.reporter_id <> auth.uid()
      and (v_type in ('', 'all') or occurrence.type::text = v_type)
      and (v_status in ('', 'all') or occurrence.status::text = v_status)
      and (v_visibility in ('', 'all') or occurrence.visibility::text = v_visibility)
      and (p_created_from is null or occurrence.created_at >= p_created_from::timestamptz)
      and (p_created_to is null or occurrence.created_at < (p_created_to + 1)::timestamptz)
      and (v_query = '' or occurrence.id::text = v_query
        or lower(coalesce(pet.name, '')) like v_pattern escape chr(92)
        or lower(occurrence.city) like v_pattern escape chr(92)
        or lower(occurrence.region) like v_pattern escape chr(92)
        or lower(coalesce(occurrence.public_reference, '')) like v_pattern escape chr(92)
        or lower(occurrence.description) like v_pattern escape chr(92))
  ), numbered as (
    select filtered.*, count(*) over() as total_count
    from filtered
  )
  select numbered.id, numbered.type, numbered.status, numbered.visibility,
    numbered.city, numbered.region, numbered.public_reference,
    numbered.last_seen_at, numbered.description, numbered.created_at,
    numbered.name, numbered.species, numbered.cover_photo_path, numbered.total_count
  from numbered
  order by numbered.created_at desc, numbered.id asc
  limit p_page_size offset v_offset;
end;
$$;

create or replace function buscapet_private.admin_get_occurrence(p_occurrence uuid)
returns table(
  occurrence_id uuid,
  occurrence_type text,
  occurrence_status text,
  visibility text,
  city text,
  region text,
  public_reference text,
  last_seen_at timestamptz,
  description text,
  created_at timestamptz,
  updated_at timestamptz,
  pet_name text,
  pet_species text,
  pet_breed text,
  pet_coat_description text,
  pet_distinctive_features text,
  photos jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not buscapet_private.is_active(auth.uid()) or not (
    buscapet_private.has_role(auth.uid(), 'moderador'::public.app_role)
    or buscapet_private.has_role(auth.uid(), 'administrador'::public.app_role)
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
  select occurrence.id, occurrence.type::text, occurrence.status::text,
    occurrence.visibility::text, occurrence.city, occurrence.region,
    occurrence.public_reference, occurrence.last_seen_at, occurrence.description,
    occurrence.created_at, occurrence.updated_at, pet.name, pet.species::text,
    pet.breed, pet.coat_description, pet.distinctive_features,
    coalesce((select jsonb_agg(jsonb_build_object(
      'id', photo.id, 'storage_path', photo.storage_path,
      'mime_type', photo.mime_type, 'byte_size', photo.byte_size,
      'created_at', photo.created_at
    ) order by photo.is_cover desc, photo.created_at, photo.id)
      from public.occurrence_photos photo
      where photo.occurrence_id = occurrence.id), '[]'::jsonb)
  from public.occurrences occurrence
  left join public.pets pet on pet.id = occurrence.pet_id
  where occurrence.id = p_occurrence
    and occurrence.visibility in ('public'::public.occurrence_visibility,
      'under_review'::public.occurrence_visibility)
    and occurrence.reporter_id <> auth.uid();
  if not found then
    raise exception 'occurrence not found or unavailable' using errcode = 'P0002';
  end if;
end;
$$;

-- O responsável pode incluir, corrigir ou revogar o contato consentido.
create function buscapet_private.set_occurrence_contact_v2(
  p_occurrence uuid, p_whatsapp text, p_consent boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_type public.occurrence_type;
  v_status public.occurrence_status;
  v_phone text := nullif(btrim(p_whatsapp), '');
begin
  if v_actor is null or not buscapet_private.is_active(v_actor) then
    raise exception 'active authenticated account required' using errcode = '42501';
  end if;
  select o.type, o.status into v_type, v_status from public.occurrences o
    where o.id = p_occurrence and o.reporter_id = v_actor for update;
  if not found then
    raise exception 'occurrence not authorized' using errcode = '42501';
  end if;
  if p_consent is null
     or (p_consent and (v_phone is null or v_phone !~ '^55[0-9]{10,11}$'))
     or (not p_consent and v_phone is not null) then
    raise exception 'invalid contact consent' using errcode = '22023';
  end if;
  if p_consent then
    insert into buscapet_private.occurrence_contacts(occurrence_id, whatsapp)
    values (p_occurrence, v_phone)
    on conflict (occurrence_id) do update
      set whatsapp = excluded.whatsapp, consented_at = now();
  else
    -- Encerrar o alerta já bloqueia o contato para terceiros.
    if v_type = 'found' and v_status = 'active' then
      raise exception 'active found occurrence requires contact' using errcode = '23514';
    end if;
    delete from buscapet_private.occurrence_contacts where occurrence_id = p_occurrence;
  end if;
end;
$$;
create function public.set_occurrence_contact_v2(
  p_occurrence uuid, p_whatsapp text, p_consent boolean
) returns void language sql security invoker set search_path = '' as $$
  select buscapet_private.set_occurrence_contact_v2(p_occurrence, p_whatsapp, p_consent);
$$;

-- Informa se há contato autorizado sem revelar o número.
create function public.occurrence_has_contact_v2(p_occurrence uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select public.get_occurrence_contact_v2(p_occurrence) is not null;
$$;

revoke all on function buscapet_private.set_occurrence_contact_v2(uuid, text, boolean),
  public.set_occurrence_contact_v2(uuid, text, boolean),
  public.occurrence_has_contact_v2(uuid) from public, anon, authenticated;
grant execute on function buscapet_private.set_occurrence_contact_v2(uuid, text, boolean),
  public.set_occurrence_contact_v2(uuid, text, boolean),
  public.occurrence_has_contact_v2(uuid) to authenticated;

commit;
