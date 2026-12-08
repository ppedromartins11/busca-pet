begin;
create extension if not exists pgtap with schema extensions;
set search_path=public,extensions;
select plan(23);
insert into auth.users(id,email) values
('a2300000-0000-0000-0000-000000000001','v2-map-owner@example.test'),
('a2300000-0000-0000-0000-000000000002','v2-map-reporter@example.test'),
('a2300000-0000-0000-0000-000000000003','v2-map-other@example.test');
insert into public.occurrences(id,reporter_id,type,status,visibility,city,region,last_seen_at,description) values
('a2300000-0000-0000-0000-000000000011','a2300000-0000-0000-0000-000000000001','lost','active','public','Campo Grande','Centro',now(),'Alerta de teste ativo'),
('a2300000-0000-0000-0000-000000000012','a2300000-0000-0000-0000-000000000001','found','active','public','Campo Grande','Centro',now(),'Alerta de teste encontrado'),
('a2300000-0000-0000-0000-000000000013','a2300000-0000-0000-0000-000000000001','lost','closed','public','Campo Grande','Centro',now(),'Alerta de teste fechado'),
('a2300000-0000-0000-0000-000000000014','a2300000-0000-0000-0000-000000000001','lost','active','under_review','Campo Grande','Centro',now(),'Alerta de teste oculto');

select ok(not has_function_privilege('anon','public.create_sighting_v2(uuid,timestamptz,text,text,text,numeric,numeric,text,boolean)','EXECUTE'),'anon cannot create');
select is(extensions.st_y(buscapet_private.approximate_region_v2(-20.4525,-54.6125)::extensions.geometry)::numeric,-20.45::numeric,'negative tie matches frontend');
select throws_ok($$select buscapet_private.approximate_region_v2(91,0)$$,'22023',null,'invalid latitude');
set local role authenticated;
select set_config('request.jwt.claim.sub','a2300000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.create_sighting_v2('a2300000-0000-0000-0000-000000000012',now(),'Centro','Relato válido',null,null,null,null,false)$$,'42501',null,'found denied');
select throws_ok($$select public.create_sighting_v2('a2300000-0000-0000-0000-000000000013',now(),'Centro','Relato válido',null,null,null,null,false)$$,'42501',null,'closed denied');
select throws_ok($$select public.create_sighting_v2('a2300000-0000-0000-0000-000000000014',now(),'Centro','Relato válido',null,null,null,null,false)$$,'42501',null,'hidden denied');
select throws_ok($$select public.create_sighting_v2('a2300000-0000-0000-0000-000000000011',now()+interval '1 day','Centro','Relato válido',null,null,null,null,false)$$,'22023',null,'future denied');
select throws_ok($$select public.create_sighting_v2('a2300000-0000-0000-0000-000000000011',now(),'Centro','Relato válido',null,-20.453,-54.613,'Centro',false)$$,'22023',null,'consent required');
select throws_ok($$select public.create_sighting_v2('a2300000-0000-0000-0000-000000000011',now(),'Centro','Relato válido',null,-20.453,-54.613,'x',true)$$,'23514',null,'region constraint rolls back report');
select is((select count(*)::int from public.sightings where occurrence_id='a2300000-0000-0000-0000-000000000011'),0,'no partial report');
select lives_ok($$select public.create_sighting_v2('a2300000-0000-0000-0000-000000000011',now(),'Centro','Relato válido',null,-20.453,-54.613,'Centro',true)$$,'create with region');
select lives_ok($$select public.create_sighting_v2('a2300000-0000-0000-0000-000000000011',now(),'Centro','Relato sem região',null,null,null,null,false)$$,'create without region');
select set_config('test.sighting_v2',(select sighting_id::text from public.sighting_public_locations limit 1),true);
select set_config('test.sighting_v2_no_region',(select id::text from public.sightings where occurrence_id='a2300000-0000-0000-0000-000000000011' and id<>current_setting('test.sighting_v2')::uuid),true);
select is((select count(*)::int from public.search_public_map_points(p_occurrence=>'a2300000-0000-0000-0000-000000000011') where category='sighting'),0,'pending excluded');
select throws_ok($$select public.review_sighting_v2(current_setting('test.sighting_v2')::uuid,'reviewed',true)$$,'42501',null,'reporter cannot approve');
select throws_ok($$select public.save_occurrence_region_v2('a2300000-0000-0000-0000-000000000011',-20.453,-54.613,'Centro',true)$$,'42501',null,'third party cannot move initial region');
select set_config('request.jwt.claim.sub','a2300000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.review_sighting_v2(current_setting('test.sighting_v2_no_region')::uuid,'reviewed',true)$$,'22023',null,'approval without region rolls back');
select is((select status::text from public.sightings where id=current_setting('test.sighting_v2_no_region')::uuid),'pending','review remains pending after rollback');
select lives_ok($$select public.review_sighting_v2(current_setting('test.sighting_v2')::uuid,'reviewed',true)$$,'owner approves');
select lives_ok($$select public.save_occurrence_region_v2('a2300000-0000-0000-0000-000000000011',-20.453,-54.613,'Centro',true)$$,'owner saves initial region');
reset role;
set local role anon;
select is((select count(*)::int from public.search_public_map_points(p_occurrence=>'a2300000-0000-0000-0000-000000000011') where category='sighting'),1,'approved region public');
select is((select radius_m from public.search_public_map_points(p_occurrence=>'a2300000-0000-0000-0000-000000000011') where category='sighting'),900,'public radius');
select is((select latitude::numeric from public.search_public_map_points(p_occurrence=>'a2300000-0000-0000-0000-000000000011') where category='sighting'),-20.455::numeric,'rounded public latitude');
reset role;
select is((select count(*)::int from buscapet_private.sighting_locations s where s.sighting_id=current_setting('test.sighting_v2')::uuid),0,'no exact location persisted');
select * from finish();
rollback;
