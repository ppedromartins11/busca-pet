begin;
-- All new signed-in submissions go through guarded transactional RPCs.
revoke insert on public.occurrences,public.sightings from public,anon,authenticated;
revoke insert(pet_id,reporter_id,type,city,region,public_reference,last_seen_at,description,reward_cents,visibility)
on public.occurrences from public,anon,authenticated;
revoke insert(occurrence_id,reporter_id,observed_at,area_description,direction,behavior,description)
on public.sightings from public,anon,authenticated;
revoke update(pet_id) on public.occurrences from public,anon,authenticated;

-- A sighting region is now attached and approved by the respective V2 RPC.
revoke insert,update on public.sighting_public_locations from public,anon,authenticated;
revoke insert(sighting_id,approx_location,radius_m,public_description,consented_at),
  update(approved_by_tutor) on public.sighting_public_locations from public,anon,authenticated;
revoke execute on function public.review_sighting(uuid,public.sighting_status),
  buscapet_private.review_sighting(uuid,public.sighting_status),
  public.add_sighting_coordinates(uuid,double precision,double precision),
  buscapet_private.add_sighting_coordinates(uuid,double precision,double precision)
from public,anon,authenticated;

-- Keep trusted guest ingress and its nonce/quota behavior, but accept text only
-- until a consent-aware guest region contract is implemented.
create or replace function public.ingest_guest_sighting(
  p_source_hash text, p_nonce uuid, p_occurrence uuid, p_observed_at timestamptz,
  p_area text, p_description text, p_lat double precision default null,
  p_lon double precision default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_id uuid;
begin
  if p_source_hash is null or p_source_hash !~ '^[0-9a-f]{64}$' or p_nonce is null or p_observed_at is null or p_area is null or p_description is null or p_observed_at > now()
     or p_observed_at < now() - interval '30 days'
     or char_length(trim(p_area)) not between 2 and 200
     or char_length(trim(p_description)) not between 5 and 2000
     or p_lat is not null or p_lon is not null
  then raise exception 'invalid sighting' using errcode='22023'; end if;
  if not exists (select 1 from public.occurrences where id = p_occurrence
                 and type = 'lost' and visibility = 'public' and status = 'active' for update)
  then raise exception 'occurrence unavailable'; end if;
  insert into buscapet_private.guest_sighting_nonces(nonce) values (p_nonce)
    on conflict do nothing;
  if not found then raise exception 'replayed request' using errcode = 'P0001'; end if;
  insert into buscapet_private.guest_sighting_limits(source_hash, window_start, submissions)
    values (p_source_hash, date_trunc('hour', now()), 1)
    on conflict (source_hash, window_start) do update
      set submissions = buscapet_private.guest_sighting_limits.submissions + 1
      where buscapet_private.guest_sighting_limits.submissions < 5;
  if not found then raise exception 'rate limit exceeded' using errcode = 'P0001'; end if;
  insert into public.sightings(occurrence_id, reporter_id, observed_at,
    area_description, description) values (p_occurrence, null, p_observed_at,
    trim(p_area), trim(p_description)) returning id into v_id;
  return v_id;
end;
$$;

-- Stop client-side physical deletions, including races with metadata attachment.
-- A future server-side collector must verify all references and coordinate writes.
-- Do not delete storage metadata directly; use Storage API for actual files.
create policy "v2 block client pet media deletion"
on storage.objects as restrictive for delete to anon,authenticated
using (bucket_id <> 'pet-media');

commit;
