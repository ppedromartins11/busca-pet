begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(19);

select ok((select relrowsecurity from pg_class where oid='public.pet_cards'::regclass), 'card RLS');
select ok((select relrowsecurity from pg_class where oid='public.care_events'::regclass), 'care RLS');
select ok((select relrowsecurity from pg_class where oid='public.favorites'::regclass), 'favorites RLS');
select ok(not has_table_privilege('anon','public.pet_cards','SELECT'), 'anon cannot read cards');
select ok(not has_table_privilege('anon','public.care_events','SELECT'), 'anon cannot read care');
select ok(not has_table_privilege('anon','public.favorites','SELECT'), 'anon cannot read favorites');

insert into auth.users(id,email) values
('a2000000-0000-0000-0000-000000000001','v2-tutor-a@example.test'),
('a2000000-0000-0000-0000-000000000002','v2-tutor-b@example.test');
insert into public.pets(id,owner_id,name,species) values
('a2000000-0000-0000-0000-000000000011','a2000000-0000-0000-0000-000000000001','Lua','cat'),
('a2000000-0000-0000-0000-000000000012','a2000000-0000-0000-0000-000000000002','Sol','dog');
insert into public.occurrences(id,reporter_id,pet_id,type,visibility,city,region,last_seen_at,description) values
('a2000000-0000-0000-0000-000000000021','a2000000-0000-0000-0000-000000000002','a2000000-0000-0000-0000-000000000012','lost','public','Campo Grande','Centro',now()-interval '1 day','Registro de teste público.'),
('a2000000-0000-0000-0000-000000000022','a2000000-0000-0000-0000-000000000002','a2000000-0000-0000-0000-000000000012','lost','private','Campo Grande','Centro',now()-interval '1 day','Registro de teste privado.');

set local role authenticated;
select set_config('request.jwt.claim.sub','a2000000-0000-0000-0000-000000000001',true);
select lives_ok($$insert into public.pet_cards(pet_id,weight_kg) values ('a2000000-0000-0000-0000-000000000011',4.5)$$,'owner creates card');
select throws_ok($$insert into public.pet_cards(pet_id) values ('a2000000-0000-0000-0000-000000000012')$$,'42501',null,'cannot create another pet card');
select throws_ok($$update public.pet_cards set weight_kg=-1$$,'23514',null,'negative weight rejected');
select lives_ok($$insert into public.care_events(pet_id,title,category,date) values ('a2000000-0000-0000-0000-000000000011','Consulta','vet',current_date)$$,'owner creates care');
select throws_ok($$insert into public.care_events(pet_id,title,category,date) values ('a2000000-0000-0000-0000-000000000012','Consulta','vet',current_date)$$,'42501',null,'cannot create another pet care');
select throws_ok($$insert into public.care_events(pet_id,title,category,date) values ('a2000000-0000-0000-0000-000000000011','Consulta','invalid',current_date)$$,'23514',null,'invalid care category');
select lives_ok($$insert into public.favorites(occurrence_id) values ('a2000000-0000-0000-0000-000000000021')$$,'save public favorite');
select throws_ok($$insert into public.favorites(occurrence_id) values ('a2000000-0000-0000-0000-000000000021')$$,'23505',null,'duplicate favorite rejected');
select throws_ok($$insert into public.favorites(occurrence_id) values ('a2000000-0000-0000-0000-000000000022')$$,'42501',null,'private favorite denied');
select set_config('request.jwt.claim.sub','a2000000-0000-0000-0000-000000000002',true);
select is((select count(*)::integer from public.pet_cards),0,'other tutor sees no cards');
select is((select count(*)::integer from public.care_events),0,'other tutor sees no care');
select is((select count(*)::integer from public.favorites),0,'other tutor sees no favorites');
reset role;
delete from public.pets where id='a2000000-0000-0000-0000-000000000011';
select is((select count(*)::integer from public.pet_cards where pet_id='a2000000-0000-0000-0000-000000000011'),0,'pet deletion cascades card');
select * from finish();
rollback;
