begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(18);

insert into auth.users(id, email) values
  ('91000000-0000-0000-0000-000000000001', 'shared-owner@example.test'),
  ('91000000-0000-0000-0000-000000000002', 'shared-other@example.test');
insert into public.occurrences(id, reporter_id, type, city, region, last_seen_at, description) values
  ('91000000-0000-0000-0000-000000000011', '91000000-0000-0000-0000-000000000001', 'lost', 'Campo Grande', 'Centro', now() - interval '2 days', 'Primeira busca do mesmo animal.'),
  ('91000000-0000-0000-0000-000000000012', '91000000-0000-0000-0000-000000000001', 'lost', 'Campo Grande', 'Centro', now() - interval '1 day', 'Segunda busca do mesmo animal.'),
  ('91000000-0000-0000-0000-000000000013', '91000000-0000-0000-0000-000000000001', 'found', 'Campo Grande', 'Centro', now() - interval '1 day', 'Animal encontrado com contato.');

-- Compartilhamento do arquivo entre registros.
insert into public.occurrence_photos(occurrence_id, uploaded_by, storage_path, mime_type, byte_size) values
  ('91000000-0000-0000-0000-000000000011', '91000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000001/00000001-0000-0000-0000-000000000000.jpg', 'image/jpeg', 100);
select lives_ok($$insert into public.occurrence_photos(occurrence_id, uploaded_by, storage_path, mime_type, byte_size) values
  ('91000000-0000-0000-0000-000000000012', '91000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000001/00000001-0000-0000-0000-000000000000.jpg', 'image/jpeg', 100)$$,
  'the same file illustrates two occurrences');
select throws_ok($$insert into public.occurrence_photos(occurrence_id, uploaded_by, storage_path, mime_type, byte_size) values
  ('91000000-0000-0000-0000-000000000012', '91000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000001/00000001-0000-0000-0000-000000000000.jpg', 'image/jpeg', 100)$$,
  '23505', null, 'the same file cannot be linked twice to one occurrence');
delete from public.occurrence_photos where occurrence_id = '91000000-0000-0000-0000-000000000011';
select is((select count(*)::int from public.occurrence_photos where occurrence_id = '91000000-0000-0000-0000-000000000012'), 1,
  'unlinking one occurrence preserves the other reference');

-- Privilégios das funções.
select ok(not has_function_privilege('anon', 'public.set_occurrence_contact_v2(uuid,text,boolean)', 'EXECUTE'), 'anon cannot change contact');
select ok(not has_function_privilege('anon', 'public.occurrence_has_contact_v2(uuid)', 'EXECUTE'), 'anon cannot probe contact');
select ok(has_function_privilege('authenticated', 'public.set_occurrence_contact_v2(uuid,text,boolean)', 'EXECUTE'), 'authenticated can call contact update');
select ok(not (select prosecdef from pg_proc where oid = 'public.set_occurrence_contact_v2(uuid,text,boolean)'::regprocedure), 'exposed wrapper is security invoker');

set local role authenticated;
select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000001', true);
select lives_ok($$select public.set_occurrence_contact_v2('91000000-0000-0000-0000-000000000012', '5567999990000', true)$$, 'owner grants contact');
select throws_ok($$select public.set_occurrence_contact_v2('91000000-0000-0000-0000-000000000012', '999', true)$$, '22023', null, 'invalid phone is rejected');
select throws_ok($$select public.set_occurrence_contact_v2('91000000-0000-0000-0000-000000000012', '5567999990000', false)$$, '22023', null, 'phone without consent is rejected');
select throws_ok($$select public.set_occurrence_contact_v2('91000000-0000-0000-0000-000000000012', '5567999990000', null)$$, '22023', null, 'consent must be explicit');
select throws_ok($$select public.set_occurrence_contact_v2('91000000-0000-0000-0000-000000000013', null, false)$$, '23514', null, 'active found occurrence keeps its contact');

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000002', true);
select ok(public.occurrence_has_contact_v2('91000000-0000-0000-0000-000000000012'), 'another account sees that contact is available');
select throws_ok($$select public.set_occurrence_contact_v2('91000000-0000-0000-0000-000000000012', '5567888880000', true)$$, '42501', null, 'another account cannot replace contact');
select throws_ok($$select public.set_occurrence_contact_v2('91000000-0000-0000-0000-000000000012', null, false)$$, '42501', null, 'another account cannot revoke contact');

select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000001', true);
select lives_ok($$select public.set_occurrence_contact_v2('91000000-0000-0000-0000-000000000012', null, false)$$, 'owner revokes contact');
select set_config('request.jwt.claim.sub', '91000000-0000-0000-0000-000000000002', true);
select ok(not public.occurrence_has_contact_v2('91000000-0000-0000-0000-000000000012'), 'revoked contact is no longer available');
reset role;
select is((select count(*)::int from buscapet_private.occurrence_contacts where occurrence_id = '91000000-0000-0000-0000-000000000012'), 0, 'revocation removes the stored number');

select * from finish();
rollback;
