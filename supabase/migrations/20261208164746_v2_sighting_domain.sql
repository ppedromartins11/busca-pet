begin;

-- Grade de 0,005 graus. Os centros antigos de 0,01 continuam válidos.
alter table public.occurrence_public_locations drop constraint occurrence_location_is_approximate;
alter table public.occurrence_public_locations add constraint occurrence_location_is_approximate
check (mod(round(extensions.st_y(approx_location::extensions.geometry)::numeric, 10)*200,1)=0
   and mod(round(extensions.st_x(approx_location::extensions.geometry)::numeric, 10)*200,1)=0);
alter table public.sighting_public_locations drop constraint sighting_location_is_approximate;
alter table public.sighting_public_locations add constraint sighting_location_is_approximate
check (mod(round(extensions.st_y(approx_location::extensions.geometry)::numeric, 10)*200,1)=0
   and mod(round(extensions.st_x(approx_location::extensions.geometry)::numeric, 10)*200,1)=0);

-- Sem persistir coordenadas exatas. O arredondamento replica Math.round
-- inclusive nos empates negativos. A validação rejeita NaN e infinitos.
create function buscapet_private.approximate_region_v2(p_lat numeric,p_lon numeric)
returns extensions.geography language plpgsql immutable security invoker set search_path = '' as $$
begin
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90)
     or not (p_lon between -180 and 180) then
    raise exception 'invalid region' using errcode = '22023';
  end if;
  return extensions.st_setsrid(extensions.st_makepoint(
    (floor(p_lon*200+0.5)/200)::double precision,
    (floor(p_lat*200+0.5)/200)::double precision),4326)::extensions.geography;
end;
$$;
revoke all on function buscapet_private.approximate_region_v2(numeric,numeric) from public,anon,authenticated;

create function buscapet_private.create_sighting_v2(
  p_occurrence uuid,p_observed_at timestamptz,p_area text,p_description text,
  p_direction text,p_lat numeric,p_lon numeric,p_region_description text,p_consent boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_point extensions.geography;
begin
  if v_actor is null or not buscapet_private.is_active(v_actor) then
    raise exception 'active authenticated account required' using errcode='42501';
  end if;
  if p_observed_at is null or p_observed_at > now()
     or char_length(coalesce(p_direction,'')) > 200
     or p_consent is null or (p_lat is null) <> (p_lon is null)
     or (p_consent and p_lat is null) or (not p_consent and p_lat is not null)
     or (not p_consent and nullif(btrim(p_region_description),'') is not null) then
    raise exception 'invalid sighting input' using errcode='22023';
  end if;
  -- Lock da ocorrência serializa criação com encerramento/moderação.
  perform 1 from public.occurrences o where o.id=p_occurrence
    and o.type='lost' and o.status='active' and o.visibility='public' for update;
  if not found then
    raise exception 'occurrence not open for sightings' using errcode='42501';
  end if;
  if p_consent then
    v_point := buscapet_private.approximate_region_v2(p_lat,p_lon);
  end if;
  insert into public.sightings(occurrence_id,reporter_id,observed_at,area_description,direction,description,status)
  values(p_occurrence,v_actor,p_observed_at,btrim(p_area),nullif(btrim(p_direction),''),btrim(p_description),'pending')
  returning id into v_id;
  if p_consent then
    insert into public.sighting_public_locations(sighting_id,approx_location,radius_m,public_description,consented_at,approved_by_tutor)
    values(v_id,v_point,900,btrim(p_region_description),now(),false);
  end if;
  return v_id;
end;
$$;
create function public.create_sighting_v2(
  p_occurrence uuid,p_observed_at timestamptz,p_area text,p_description text,
  p_direction text,p_lat numeric,p_lon numeric,p_region_description text,p_consent boolean
) returns uuid language sql security invoker set search_path = '' as $$
  select buscapet_private.create_sighting_v2(p_occurrence,p_observed_at,p_area,p_description,p_direction,p_lat,p_lon,p_region_description,p_consent);
$$;

-- Revisão/publicação em uma transação; o autor nunca se autoaprova,
-- exceto quando também é o responsável legítimo pelo próprio alerta.
create function buscapet_private.review_sighting_v2(p_sighting uuid,p_decision public.sighting_status,p_publish boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_occurrence uuid;
  v_status public.sighting_status;
begin
  if v_actor is null or not buscapet_private.is_active(v_actor) then
    raise exception 'active authenticated account required' using errcode='42501';
  end if;
  if p_decision is null or p_decision not in ('reviewed','rejected')
     or p_publish is null or (p_publish and p_decision <> 'reviewed') then
    raise exception 'invalid decision' using errcode='22023';
  end if;
  select s.occurrence_id into v_occurrence from public.sightings s where s.id=p_sighting;
  perform 1 from public.occurrences o where o.id=v_occurrence and o.reporter_id=v_actor
    and o.type='lost' and o.status='active' and o.visibility='public' for update;
  if not found then raise exception 'occurrence not authorized or active' using errcode='42501'; end if;
  select s.status into v_status from public.sightings s where s.id=p_sighting and s.occurrence_id=v_occurrence for update;
  if not found or (v_status <> 'pending' and not (v_status='reviewed' and p_decision='reviewed')) then
    raise exception 'sighting already decided or unavailable' using errcode='22023';
  end if;
  update public.sightings set status=p_decision where id=p_sighting;
  update public.sighting_public_locations set approved_by_tutor=p_publish where sighting_id=p_sighting;
  if p_publish and not found then
    raise exception 'consented region required' using errcode='22023';
  end if;
end;
$$;
create function public.review_sighting_v2(p_sighting uuid,p_decision public.sighting_status,p_publish boolean)
returns void language sql security invoker set search_path = '' as $$
  select buscapet_private.review_sighting_v2(p_sighting,p_decision,p_publish);
$$;

-- Região inicial: somente proprietário, sem gravar GPS exato.
-- Mantém o contrato histórico de mapa de animais perdidos.
create function buscapet_private.save_occurrence_region_v2(
  p_occurrence uuid,p_lat numeric,p_lon numeric,p_description text,p_consent boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or not buscapet_private.is_active(v_actor) then
    raise exception 'active authenticated account required' using errcode='42501';
  end if;
  if p_consent is distinct from true then
    raise exception 'consent required' using errcode='22023';
  end if;
  perform 1 from public.occurrences o where o.id=p_occurrence and o.reporter_id=v_actor
    and o.type='lost' and o.status='active' and o.visibility='public' for update;
  if not found then raise exception 'occurrence not authorized or active' using errcode='42501'; end if;
  insert into public.occurrence_public_locations(occurrence_id,approx_location,radius_m,public_description,consented_at)
  values(p_occurrence,buscapet_private.approximate_region_v2(p_lat,p_lon),900,nullif(btrim(p_description),''),now())
  on conflict(occurrence_id) do update set approx_location=excluded.approx_location,
    radius_m=900,public_description=excluded.public_description,consented_at=excluded.consented_at;
end;
$$;
create function public.save_occurrence_region_v2(
  p_occurrence uuid,p_lat numeric,p_lon numeric,p_description text,p_consent boolean
) returns void language sql security invoker set search_path = '' as $$
  select buscapet_private.save_occurrence_region_v2(p_occurrence,p_lat,p_lon,p_description,p_consent);
$$;

revoke all on function
  buscapet_private.create_sighting_v2(uuid,timestamptz,text,text,text,numeric,numeric,text,boolean),
  public.create_sighting_v2(uuid,timestamptz,text,text,text,numeric,numeric,text,boolean),
  buscapet_private.review_sighting_v2(uuid,public.sighting_status,boolean),
  public.review_sighting_v2(uuid,public.sighting_status,boolean),
  buscapet_private.save_occurrence_region_v2(uuid,numeric,numeric,text,boolean),
  public.save_occurrence_region_v2(uuid,numeric,numeric,text,boolean)
from public,anon,authenticated;
grant execute on function
  buscapet_private.create_sighting_v2(uuid,timestamptz,text,text,text,numeric,numeric,text,boolean),
  public.create_sighting_v2(uuid,timestamptz,text,text,text,numeric,numeric,text,boolean),
  buscapet_private.review_sighting_v2(uuid,public.sighting_status,boolean),
  public.review_sighting_v2(uuid,public.sighting_status,boolean),
  buscapet_private.save_occurrence_region_v2(uuid,numeric,numeric,text,boolean),
  public.save_occurrence_region_v2(uuid,numeric,numeric,text,boolean)
to authenticated;
commit;
