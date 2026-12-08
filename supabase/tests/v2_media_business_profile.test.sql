begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select plan(25);
select ok((select relrowsecurity from pg_class where oid='public.personal_profiles'::regclass),'personal RLS');
select ok(not has_table_privilege('anon','public.personal_profiles','SELECT'),'no anon personal data');
select ok(not has_table_privilege('authenticated','buscapet_private.business_details','SELECT'),'business details not directly readable');
select ok(not has_function_privilege('anon','public.replace_occurrence_cover_v2(uuid,text,text,integer)','EXECUTE'),'anonymous cannot replace cover');
insert into auth.users(id,email) values
('a2400000-0000-0000-0000-000000000001','v2-owner@example.test'),
('a2400000-0000-0000-0000-000000000002','v2-other@example.test'),
('a2400000-0000-0000-0000-000000000003','v2-admin@example.test');
insert into public.user_roles(user_id,role) values ('a2400000-0000-0000-0000-000000000003','administrador');
insert into public.pets(id,owner_id,name,species) values
('a2400000-0000-0000-0000-000000000010','a2400000-0000-0000-0000-000000000001','Lua','cat');
insert into public.occurrences(id,reporter_id,pet_id,type,city,region,last_seen_at,description) values
('a2400000-0000-0000-0000-000000000011','a2400000-0000-0000-0000-000000000001','a2400000-0000-0000-0000-000000000010','lost','Campo Grande','Centro',now(),'Ocorrência de teste válida');
insert into storage.objects(bucket_id,name,owner_id,metadata) values
('pet-media','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000021.png','a2400000-0000-0000-0000-000000000001','{"mimetype":"image/png","size":128}'::jsonb),
('pet-media','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000022.png','a2400000-0000-0000-0000-000000000001','{"mimetype":"image/png","size":128}'::jsonb),
('pet-media','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000023.png','a2400000-0000-0000-0000-000000000001','{"mimetype":"image/png","size":128}'::jsonb);
insert into public.pet_photos(pet_id,uploaded_by,storage_path,mime_type,byte_size) values
('a2400000-0000-0000-0000-000000000010','a2400000-0000-0000-0000-000000000001','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000021.png','image/png',128);
insert into public.occurrence_photos(occurrence_id,uploaded_by,storage_path,mime_type,byte_size) values
('a2400000-0000-0000-0000-000000000011','a2400000-0000-0000-0000-000000000001','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000021.png','image/png',128),
('a2400000-0000-0000-0000-000000000011','a2400000-0000-0000-0000-000000000001','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000022.png','image/png',128);
select is((select count(*)::int from public.occurrence_photos where occurrence_id='a2400000-0000-0000-0000-000000000011' and is_cover),1,'first photo cover');
set local role authenticated;
select set_config('request.jwt.claim.sub','a2400000-0000-0000-0000-000000000001',true);
select throws_ok($$insert into public.personal_profiles(contact_preference) values ('whatsapp')$$,'23514',null,'WhatsApp requires phone');
select lives_ok($$insert into public.personal_profiles(phone,contact_preference) values ('67999999999','whatsapp')$$,'own personal profile');
select throws_ok($$select public.save_business_v2('Pet Teste','petshop','Campo Grande','Centro','Rua Teste 100','5567999999999',null,'Serviços de teste válidos',false)$$,'22023',null,'commercial consent required');
select lives_ok($$select public.save_business_v2('Pet Teste','petshop','Campo Grande','Centro','Rua Teste 100','5567999999999',null,'Serviços de teste válidos',true)$$,'business submitted');
select is((select status from public.list_businesses_v2(true)),'pending','own pending business');
select is((select count(*)::int from public.list_businesses_v2(false)),0,'pending not in directory');
select throws_ok($$select public.approve_partner('a2400000-0000-0000-0000-000000000001',true)$$,'42501',null,'no self approval');
select throws_ok($$select public.replace_occurrence_cover_v2('a2400000-0000-0000-0000-000000000011','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000023.png','image/png',129)$$,'42501',null,'mismatched storage metadata rejected');
select is((select count(*)::int from public.occurrence_photos where occurrence_id='a2400000-0000-0000-0000-000000000011'),2,'failed replace preserves gallery');
select lives_ok($$select public.replace_occurrence_cover_v2('a2400000-0000-0000-0000-000000000011','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000023.png','image/png',128)$$,'replace cover');
select is((select storage_path from public.occurrence_photos where occurrence_id='a2400000-0000-0000-0000-000000000011' and is_cover),'a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000023.png','new cover');
select is((select count(*)::int from public.occurrence_photos where occurrence_id='a2400000-0000-0000-0000-000000000011'),2,'gallery count preserved');
select is((select count(*)::int from public.pet_photos where pet_id='a2400000-0000-0000-0000-000000000010'),1,'shared pet reference preserved');
select set_config('request.jwt.claim.sub','a2400000-0000-0000-0000-000000000002',true);
select is((select count(*)::int from public.personal_profiles),0,'other cannot read profile');
select throws_ok($$select public.replace_occurrence_cover_v2('a2400000-0000-0000-0000-000000000011','a2400000-0000-0000-0000-000000000001/a2400000-0000-0000-0000-000000000023.png','image/png',128)$$,'42501',null,'other cannot replace cover');
select set_config('request.jwt.claim.sub','a2400000-0000-0000-0000-000000000003',true);
select lives_ok($$select public.approve_partner('a2400000-0000-0000-0000-000000000001',true)$$,'admin approves business');
select is((select count(*)::int from public.list_businesses_v2(false)),1,'approved business visible');
select set_config('request.jwt.claim.sub','a2400000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.save_business_v2('Pet Teste Alterado','petshop','Campo Grande','Centro','Rua Teste 100','5567999999999',null,'Serviços de teste válidos',true)$$,'edit requests renewed review');
select is((select count(*)::int from public.list_businesses_v2(false)),0,'edited listing hidden pending approval');
reset role;
select is((select count(*)::int from storage.objects where bucket_id='pet-media' and name like 'a2400000-0000-0000-0000-000000000001/%'),3,'no physical deletion in metadata transaction');
select * from finish();
rollback;
