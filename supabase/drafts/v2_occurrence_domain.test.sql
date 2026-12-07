begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(20);

select ok((select relrowsecurity from pg_class where oid='public.occurrence_animal_details'::regclass),'details RLS');
select ok((select relrowsecurity from pg_class where oid='buscapet_private.occurrence_contacts'::regclass),'contacts RLS');
select ok(not has_table_privilege('authenticated','buscapet_private.occurrence_contacts','SELECT'),'contact table not readable');
select ok(not has_table_privilege('authenticated','public.occurrence_animal_details','INSERT'),'details cannot be forged directly');
select ok(not has_function_privilege('anon','public.get_occurrence_contact_v2(uuid)','EXECUTE'),'anonymous cannot obtain contact');

insert into auth.users(id,email) values
('a2200000-0000-0000-0000-000000000001','v2-occ-a@example.test'),
('a2200000-0000-0000-0000-000000000002','v2-occ-b@example.test');
insert into public.pets(id,owner_id,name,species) values
('a2200000-0000-0000-0000-000000000011','a2200000-0000-0000-0000-000000000001','Lua','cat'),
('a2200000-0000-0000-0000-000000000012','a2200000-0000-0000-0000-000000000002','Sol','dog');
set local role authenticated;
select set_config('request.jwt.claim.sub','a2200000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.create_occurrence_v2('lost',null,'Campo Grande','Centro',null,now(),'Perda de animal de teste',0,null,null,false)$$,'23514',null,'lost requires pet');
select throws_ok($$select public.create_occurrence_v2('lost','a2200000-0000-0000-0000-000000000012','Campo Grande','Centro',null,now(),'Perda de animal de teste',0,null,null,false)$$,'42501',null,'foreign pet rejected');
select lives_ok($$select public.create_occurrence_v2('lost','a2200000-0000-0000-0000-000000000011','Campo Grande','Centro',null,now(),'Perda de animal de teste',100,null,null,false)$$,'lost with own pet');
select throws_ok($$select public.create_occurrence_v2('found',null,'Campo Grande','Centro',null,now(),'Animal encontrado teste',0,null,null,false)$$,'23514',null,'found requires consent');
select throws_ok($$select public.create_occurrence_v2('found','a2200000-0000-0000-0000-000000000011','Campo Grande','Centro',null,now(),'Animal encontrado teste',0,null,'5567999999999',true)$$,'23514',null,'found must be independent');
select throws_ok($$select public.create_occurrence_v2('found',null,'Campo Grande','Centro',null,now(),'Animal encontrado teste',1,null,'5567999999999',true)$$,'23514',null,'found reward prohibited');
select throws_ok($$select public.create_occurrence_v2('found',null,'Campo Grande','Centro',null,now(),'Animal encontrado teste',0,'{"species":"invalid"}','5567999999999',true)$$,'23514',null,'invalid traits rollback');
select lives_ok($$select public.create_occurrence_v2('found',null,'Campo Grande','Centro',null,now(),'Animal encontrado teste',0,'{"species":"dog"}','5567999999999',true)$$,'found with consent');
reset role;
select is((select count(*)::int from public.occurrences where reporter_id='a2200000-0000-0000-0000-000000000001'),2,'only valid occurrences persisted');
select is((select count(*)::int from public.occurrence_animal_details d join public.occurrences o on o.id=d.occurrence_id where o.reporter_id='a2200000-0000-0000-0000-000000000001'),2,'atomic details');
select set_config('test.v2_found',(select id::text from public.occurrences where reporter_id='a2200000-0000-0000-0000-000000000001' and type='found'),true);
set local role authenticated;
select set_config('request.jwt.claim.sub','a2200000-0000-0000-0000-000000000002',true);
select is(public.get_occurrence_contact_v2(current_setting('test.v2_found')::uuid),'5567999999999','authenticated reads active public consented contact');
reset role;
update public.occurrences set visibility='under_review' where id=current_setting('test.v2_found')::uuid;
set local role authenticated;
select is(public.get_occurrence_contact_v2(current_setting('test.v2_found')::uuid),null::text,'hidden contact unavailable to another tutor');
select is((select count(*)::int from public.occurrence_animal_details where occurrence_id=current_setting('test.v2_found')::uuid),0,'hidden details unavailable to another tutor');
reset role;
delete from public.pets where id='a2200000-0000-0000-0000-000000000011';
select is((select d.pet_name from public.occurrence_animal_details d join public.occurrences o on o.id=d.occurrence_id where o.reporter_id='a2200000-0000-0000-0000-000000000001' and o.type='lost'),'Lua','snapshot survives pet removal');
select ok(exists(select 1 from public.occurrences where reporter_id='a2200000-0000-0000-0000-000000000001' and type='lost' and pet_id is null),'historical occurrence preserved');
select * from finish();
rollback;
