begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(33);

insert into auth.users(id, email) values
  ('92000000-0000-0000-0000-000000000001', 'account-owner@example.test'),
  ('92000000-0000-0000-0000-000000000002', 'account-other@example.test'),
  ('92000000-0000-0000-0000-000000000003', 'account-moderator@example.test'),
  ('92000000-0000-0000-0000-000000000004', 'account-suspended@example.test');
insert into public.user_roles(user_id, role) values ('92000000-0000-0000-0000-000000000003', 'moderador');
update public.profiles set status = 'suspended' where id = '92000000-0000-0000-0000-000000000004';
insert into public.pets(id, owner_id, name, species) values
  ('92000000-0000-0000-0000-000000000011', '92000000-0000-0000-0000-000000000001', 'Lua', 'cat'),
  ('92000000-0000-0000-0000-000000000012', '92000000-0000-0000-0000-000000000002', 'Nina', 'dog');
insert into public.occurrences(id, reporter_id, pet_id, type, city, region, last_seen_at, description) values
  ('92000000-0000-0000-0000-000000000021', '92000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000011', 'lost', 'Campo Grande', 'Centro', now() - interval '1 day', 'Alerta da conta que será excluída.'),
  ('92000000-0000-0000-0000-000000000022', '92000000-0000-0000-0000-000000000002', '92000000-0000-0000-0000-000000000012', 'lost', 'Campo Grande', 'Centro', now() - interval '1 day', 'Alerta da conta que permanece.');
insert into public.sightings(id, occurrence_id, reporter_id, observed_at, area_description, description) values
  ('92000000-0000-0000-0000-000000000031', '92000000-0000-0000-0000-000000000022', '92000000-0000-0000-0000-000000000001', now() - interval '1 hour', 'Centro', 'Pista enviada pela conta excluída.'),
  ('92000000-0000-0000-0000-000000000032', '92000000-0000-0000-0000-000000000022', '92000000-0000-0000-0000-000000000003', now() - interval '1 hour', 'Centro', 'Pista enviada por outra conta.');
insert into buscapet_private.occurrence_reports(id, occurrence_id, reporter_id, category, description) values
  ('92000000-0000-0000-0000-000000000041', '92000000-0000-0000-0000-000000000021', '92000000-0000-0000-0000-000000000002', 'other', 'Denúncia do alerta excluído.'),
  ('92000000-0000-0000-0000-000000000042', '92000000-0000-0000-0000-000000000022', '92000000-0000-0000-0000-000000000001', 'other', 'Denúncia feita pela conta excluída.');

-- Foto e dados do perfil privado.
set local role authenticated;
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000001', true);
select lives_ok($$insert into public.personal_profiles(phone, contact_preference, avatar) values ('67999999999', 'whatsapp', 'data:image/jpeg;base64,/9j/4AAQ')$$, 'owner saves private avatar');
select throws_ok($$update public.personal_profiles set avatar = 'data:image/svg+xml;base64,PHN2Zz4='$$, '23514', null, 'only JPEG data is accepted');
select throws_ok($$update public.personal_profiles set avatar = 'https://example.test/a.jpg'$$, '23514', null, 'external avatar is rejected');
select throws_ok($$update public.personal_profiles set avatar = 'data:image/jpeg;base64,' || repeat('A', 160000)$$, '23514', null, 'oversized avatar is rejected');
select throws_ok($$update public.personal_profiles set owner_id = '92000000-0000-0000-0000-000000000002'$$, '42501', null, 'owner column cannot be changed');
select set_config('request.jwt.claim.sub', '92000000-0000-0000-0000-000000000002', true);
select is((select count(*)::int from public.personal_profiles), 0, 'another account cannot read the avatar');
update public.personal_profiles set avatar = null;
reset role;
select is((select avatar from public.personal_profiles where owner_id = '92000000-0000-0000-0000-000000000001'), 'data:image/jpeg;base64,/9j/4AAQ', 'another account cannot change the avatar');

-- Contrato da exclusão.
select ok(not has_function_privilege('anon', 'public.delete_my_account_v2(boolean)', 'EXECUTE'), 'anon cannot delete accounts');
select ok(not (select prosecdef from pg_proc where oid = 'public.delete_my_account_v2(boolean)'::regprocedure), 'exposed wrapper is security invoker');

create function public.test_sign(p_user uuid, p_method text, p_age interval) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user::text, true);
  select set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated',
    'amr', jsonb_build_array(jsonb_build_object('method', p_method, 'timestamp', extract(epoch from now() - p_age)::bigint)))::text, true);
$$;
set local role authenticated;
select public.test_sign('92000000-0000-0000-0000-000000000001', 'password', '1 minute');
select throws_ok($$select public.delete_my_account_v2(false)$$, '22023', null, 'explicit confirmation is required');
select throws_ok($$select public.delete_my_account_v2(null)$$, '22023', null, 'null is not a confirmation');
select public.test_sign('92000000-0000-0000-0000-000000000001', 'password', '6 minutes');
select throws_ok($$select public.delete_my_account_v2(true)$$, '28000', null, 'old password login is rejected');
select public.test_sign('92000000-0000-0000-0000-000000000001', 'otp', '1 minute');
select throws_ok($$select public.delete_my_account_v2(true)$$, '28000', null, 'e-mail link session is rejected');
select set_config('request.jwt.claims', '{"sub":"92000000-0000-0000-0000-000000000001","role":"authenticated","amr":["password"]}', true);
select throws_ok($$select public.delete_my_account_v2(true)$$, '28000', null, 'undated authentication is rejected');
select set_config('request.jwt.claims', '{"sub":"92000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.delete_my_account_v2(true)$$, '28000', null, 'missing authentication evidence is rejected');
select public.test_sign('92000000-0000-0000-0000-000000000003', 'password', '1 minute');
select throws_ok($$select public.delete_my_account_v2(true)$$, '55000', null, 'moderation account is protected');
select public.test_sign('92000000-0000-0000-0000-000000000004', 'password', '1 minute');
select throws_ok($$select public.delete_my_account_v2(true)$$, '42501', null, 'suspended account cannot erase its history');
reset role;
select is((select count(*)::int from auth.users where id::text like '92000000-%'), 4, 'refused attempts keep every account');

set local role authenticated;
select public.test_sign('92000000-0000-0000-0000-000000000001', 'password', '1 minute');
select lives_ok($$select public.delete_my_account_v2(true)$$, 'owner deletes own account');
select throws_ok($$select public.delete_my_account_v2(true)$$, '42501', null, 'residual token cannot act after deletion');
select throws_ok($$insert into public.pets(owner_id, name, species) values ('92000000-0000-0000-0000-000000000001', 'Sol', 'cat')$$, '42501', null, 'residual token cannot create data');
reset role;

select is((select count(*)::int from auth.users where id = '92000000-0000-0000-0000-000000000001'), 0, 'login identity removed');
select is((select count(*)::int from public.profiles where id = '92000000-0000-0000-0000-000000000001'), 0, 'profile removed');
select is((select count(*)::int from public.personal_profiles where owner_id = '92000000-0000-0000-0000-000000000001'), 0, 'private data removed');
select is((select count(*)::int from public.pets where id = '92000000-0000-0000-0000-000000000011'), 0, 'own pet removed');
select is((select count(*)::int from public.occurrences where id = '92000000-0000-0000-0000-000000000021'), 0, 'own occurrence removed');
select is((select count(*)::int from public.sightings where id = '92000000-0000-0000-0000-000000000031'), 0, 'own sighting removed');
select is((select count(*)::int from buscapet_private.occurrence_reports where id = '92000000-0000-0000-0000-000000000041'), 0, 'report of the removed occurrence removed');
select ok((select reporter_id is null from buscapet_private.occurrence_reports where id = '92000000-0000-0000-0000-000000000042'), 'report of another occurrence is kept without identity');
select is((select count(*)::int from auth.users where id::text like '92000000-%'), 3, 'other accounts preserved');
select is((select count(*)::int from public.pets where id = '92000000-0000-0000-0000-000000000012'), 1, 'other pet preserved');
select is((select count(*)::int from public.occurrences where id = '92000000-0000-0000-0000-000000000022'), 1, 'other occurrence preserved');
select is((select count(*)::int from public.sightings where id = '92000000-0000-0000-0000-000000000032'), 1, 'other sighting preserved');

select * from finish();
rollback;
