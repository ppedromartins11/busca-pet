begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select plan(14);
select ok(not has_any_column_privilege('authenticated','public.occurrences','INSERT'),'no occurrence direct insert');
select ok(not has_any_column_privilege('authenticated','public.sightings','INSERT'),'no sighting direct insert');
select ok(not has_column_privilege('authenticated','public.occurrences','pet_id','UPDATE'),'no direct pet relink');
select ok(not has_any_column_privilege('authenticated','public.sighting_public_locations','INSERT'),'no direct region insert');
select ok(not has_any_column_privilege('authenticated','public.sighting_public_locations','UPDATE'),'no direct publication');
select ok(not has_function_privilege('authenticated','public.review_sighting(uuid,public.sighting_status)','EXECUTE'),'legacy review revoked');
select ok(not has_function_privilege('authenticated','buscapet_private.review_sighting(uuid,public.sighting_status)','EXECUTE'),'private legacy review revoked');
select ok(not has_function_privilege('authenticated','public.add_sighting_coordinates(uuid,double precision,double precision)','EXECUTE'),'legacy exact write revoked');
select ok(not has_function_privilege('authenticated','buscapet_private.add_sighting_coordinates(uuid,double precision,double precision)','EXECUTE'),'private exact write revoked');
insert into auth.users(id,email) values ('a2500000-0000-0000-0000-000000000001','v2-media-guard@example.test');
insert into public.pets(id,owner_id,name,species) values ('a2500000-0000-0000-0000-000000000011','a2500000-0000-0000-0000-000000000001','Lua','cat');
insert into public.occurrences(id,reporter_id,pet_id,type,city,region,last_seen_at,description) values
('a2500000-0000-0000-0000-000000000021','a2500000-0000-0000-0000-000000000001','a2500000-0000-0000-0000-000000000011','lost','Campo Grande','Centro',now(),'Alerta público de teste');
insert into storage.objects(bucket_id,name,owner_id,metadata) values
('pet-media','a2500000-0000-0000-0000-000000000001/a2500000-0000-0000-0000-000000000031.png','a2500000-0000-0000-0000-000000000001','{"mimetype":"image/png","size":128}'::jsonb);
insert into public.pet_photos(pet_id,uploaded_by,storage_path,mime_type,byte_size) values
('a2500000-0000-0000-0000-000000000011','a2500000-0000-0000-0000-000000000001','a2500000-0000-0000-0000-000000000001/a2500000-0000-0000-0000-000000000031.png','image/png',128);
insert into public.occurrence_photos(occurrence_id,uploaded_by,storage_path,mime_type,byte_size) values
('a2500000-0000-0000-0000-000000000021','a2500000-0000-0000-0000-000000000001','a2500000-0000-0000-0000-000000000001/a2500000-0000-0000-0000-000000000031.png','image/png',128);
set local role authenticated;
select set_config('request.jwt.claim.sub','a2500000-0000-0000-0000-000000000001',true);
select throws_ok($$insert into public.occurrences(reporter_id,type,city,region,last_seen_at,description,visibility) values
(auth.uid(),'lost','Campo Grande','Centro',now(),'Tentativa de bypass','private')$$,'42501',null,'private creation blocked');
select throws_ok($$insert into public.sightings(occurrence_id,reporter_id,observed_at,area_description,description) values
('a2500000-0000-0000-0000-000000000021',auth.uid(),now(),'Centro','Tentativa de bypass')$$,'42501',null,'sighting bypass blocked');
-- Storage metadata is read-only outside the Storage API. Inspect the RLS policy
-- here; actual object deletion must be exercised through HTTP in integration tests.
select ok(exists (
  select 1 from pg_catalog.pg_policy p
  where p.polrelid='storage.objects'::regclass
    and p.polname='v2 block client pet media deletion'
    and not p.polpermissive and p.polcmd='d'
    and 'authenticated'::regrole::oid = any(p.polroles)
    and 'anon'::regrole::oid = any(p.polroles)
    and pg_catalog.pg_get_expr(p.polqual,p.polrelid) = '(bucket_id <> ''pet-media''::text)'
), 'restrictive delete policy protects pet-media for both client roles');
select lives_ok($$delete from public.pet_photos where pet_id='a2500000-0000-0000-0000-000000000011'$$,'private photo metadata can be removed');
reset role;
select is((select count(*)::int from storage.objects where bucket_id='pet-media' and name like 'a2500000-0000-0000-0000-000000000001/%'),1,'shared object survives metadata removal');
select * from finish();
rollback;
