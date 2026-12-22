begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(23);

insert into auth.users(id, email) values
  ('92000000-0000-0000-0000-000000000001', 'limit-owner@example.test'),
  ('92000000-0000-0000-0000-000000000002', 'limit-other@example.test'),
  ('92000000-0000-0000-0000-000000000003', 'limit-daily@example.test');

create function pg_temp.found_alert() returns uuid language sql as $$
  select public.create_occurrence_v2('found', null, 'Campo Grande', 'Centro', null,
    now() - interval '1 hour', 'Animal encontrado perto da praça.', 0,
    '{"species":"dog"}'::jsonb, '5567999990000', true);
$$;
create function pg_temp.sighting() returns uuid language sql as $$
  select public.create_sighting_v2('92000000-0000-0000-0000-000000000011',
    now() - interval '1 hour', 'Perto da praça', 'Animal visto correndo.', null, null, null, null, false);
$$;

-- As funções internas não são chamáveis por clientes.
select ok(not has_function_privilege('authenticated', 'buscapet_private.limit_occurrence_rate()', 'EXECUTE'), 'occurrence limiter is internal');
select ok(not has_function_privilege('authenticated', 'buscapet_private.limit_sighting_rate()', 'EXECUTE'), 'sighting limiter is internal');
select ok(not has_function_privilege('anon', 'public.get_occurrence_contact_v2(uuid)', 'EXECUTE'), 'anon still cannot read contact');

-- Alertas: 5 por hora.
set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000001', true);
select lives_ok($$select pg_temp.found_alert() from generate_series(1, 5)$$, 'five alerts in one hour are accepted');
select throws_ok($$select pg_temp.found_alert()$$, 'P0001', 'occurrence rate limit exceeded', 'sixth alert in one hour is refused');
reset role;
select is((select count(*)::int from public.occurrences where reporter_id = '92000000-0000-0000-0000-000000000001'), 5, 'refused alert leaves no record');

set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000002', true);
select lives_ok($$select pg_temp.found_alert()$$, 'the limit of one account does not affect another');
reset role;
update public.occurrences set created_at = now() - interval '61 minutes'
  where reporter_id = '92000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000001', true);
select lives_ok($$select pg_temp.found_alert()$$, 'publishing is possible again after one hour');
reset role;

-- Alertas: 10 em 24 horas. Sem usuário autenticado, a manutenção não é limitada.
select set_config('request.jwt.claim.sub', '', true);
select lives_ok($$insert into public.occurrences(reporter_id, type, city, region, last_seen_at, description, created_at)
  select '92000000-0000-0000-0000-000000000003', 'found', 'Campo Grande', 'Centro', now() - interval '3 hours',
    'Alerta distribuído ao longo do dia.', now() - interval '2 hours' from generate_series(1, 10)$$, 'maintenance inserts are not limited');
set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000003', true);
select throws_ok($$select pg_temp.found_alert()$$, 'P0001', 'occurrence rate limit exceeded', 'eleventh alert in 24 hours is refused');
reset role;
update public.occurrences set created_at = now() - interval '25 hours'
  where reporter_id = '92000000-0000-0000-0000-000000000003';
set local role authenticated;
select lives_ok($$select pg_temp.found_alert()$$, 'publishing is possible again after 24 hours');
reset role;

-- Avistamentos: 10 por hora e 30 em 24 horas.
select set_config('request.jwt.claim.sub', '', true);
insert into public.occurrences(id, reporter_id, type, city, region, last_seen_at, description, created_at) values
  ('92000000-0000-0000-0000-000000000011', '92000000-0000-0000-0000-000000000001', 'lost', 'Campo Grande', 'Centro',
   now() - interval '3 days', 'Animal perdido que recebe avistamentos.', now() - interval '3 days');
set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000002', true);
select lives_ok($$select pg_temp.sighting() from generate_series(1, 10)$$, 'ten sightings in one hour are accepted');
select throws_ok($$select pg_temp.sighting()$$, 'P0001', 'sighting rate limit exceeded', 'eleventh sighting in one hour is refused');
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into public.sightings(occurrence_id, reporter_id, observed_at, area_description, description, created_at)
  select '92000000-0000-0000-0000-000000000011', '92000000-0000-0000-0000-000000000003', now() - interval '3 hours',
    'Perto da praça', 'Animal visto correndo.', now() - interval '2 hours' from generate_series(1, 30);
set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000003', true);
select throws_ok($$select pg_temp.sighting()$$, 'P0001', 'sighting rate limit exceeded', 'thirty-first sighting in 24 hours is refused');
reset role;

-- Um animal encontrado só volta a ficar ativo se houver contato.
select set_config('request.jwt.claim.sub', '', true);
insert into public.occurrences(id, reporter_id, type, city, region, last_seen_at, description) values
  ('92000000-0000-0000-0000-000000000012', '92000000-0000-0000-0000-000000000002', 'found', 'Campo Grande', 'Centro', now() - interval '1 day', 'Encontrado que será encerrado.'),
  ('92000000-0000-0000-0000-000000000013', '92000000-0000-0000-0000-000000000002', 'lost', 'Campo Grande', 'Centro', now() - interval '1 day', 'Perdido que será reaberto.');
insert into buscapet_private.occurrence_contacts(occurrence_id, whatsapp) values
  ('92000000-0000-0000-0000-000000000012', '5567999990000');
set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000002', true);
select public.set_occurrence_status('92000000-0000-0000-0000-000000000012', 'closed');
select public.set_occurrence_contact_v2('92000000-0000-0000-0000-000000000012', null, false);
select throws_ok($$select public.set_occurrence_status('92000000-0000-0000-0000-000000000012', 'active')$$, '23514',
  'active found occurrence requires contact', 'found alert cannot be reopened without contact');
select is((select status::text from public.occurrences where id = '92000000-0000-0000-0000-000000000012'), 'closed', 'refused reopening keeps the status');
select public.set_occurrence_contact_v2('92000000-0000-0000-0000-000000000012', '5567999990000', true);
select lives_ok($$select public.set_occurrence_status('92000000-0000-0000-0000-000000000012', 'active')$$, 'found alert with contact can be reopened');
select public.set_occurrence_status('92000000-0000-0000-0000-000000000013', 'closed');
select lives_ok($$select public.set_occurrence_status('92000000-0000-0000-0000-000000000013', 'active')$$, 'lost alert can be reopened without contact');

-- O contato de uma conta suspensa deixa de ser entregue.
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000001', true);
select is(public.get_occurrence_contact_v2('92000000-0000-0000-0000-000000000012'), '5567999990000', 'contact of an active account is available');
reset role;
update public.profiles set status = 'suspended' where id = '92000000-0000-0000-0000-000000000002';
set local role authenticated;
select is(public.get_occurrence_contact_v2('92000000-0000-0000-0000-000000000012'), null, 'contact of a suspended account is hidden');
select ok(not public.occurrence_has_contact_v2('92000000-0000-0000-0000-000000000012'), 'suspended contact is not announced');
reset role;
select is((select count(*)::int from buscapet_private.occurrence_contacts where occurrence_id = '92000000-0000-0000-0000-000000000012'), 1, 'suspension does not erase the contact');
update public.profiles set status = 'active' where id = '92000000-0000-0000-0000-000000000002';
set local role authenticated;
select is(public.get_occurrence_contact_v2('92000000-0000-0000-0000-000000000012'), '5567999990000', 'contact returns when the account is reactivated');
reset role;

select * from finish();
rollback;
