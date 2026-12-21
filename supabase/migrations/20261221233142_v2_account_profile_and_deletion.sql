begin;

-- Foto do perfil: mesmo formato privado da demonstração local (JPEG 256 x 256
-- gerado no navegador). Fica na linha do titular, protegida pela mesma RLS.
alter table public.personal_profiles add column avatar text
  check (char_length(avatar) <= 160000 and avatar ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$');
grant insert(avatar), update(avatar) on public.personal_profiles to authenticated;

-- Exclusão individual: somente a própria conta, com senha confirmada há até
-- cinco minutos. O horário vem do JWT assinado pelo Auth, não do navegador.
create function buscapet_private.delete_my_account_v2(p_confirm boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_amr jsonb := auth.jwt() -> 'amr';
begin
  if v_actor is null then
    raise exception 'authenticated account required' using errcode = '42501';
  end if;
  perform 1 from public.profiles p where p.id = v_actor and p.status = 'active' for update;
  if not found then
    raise exception 'active authenticated account required' using errcode = '42501';
  end if;
  if p_confirm is distinct from true then
    raise exception 'explicit confirmation required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(
      case when jsonb_typeof(v_amr) = 'array' then v_amr else '[]'::jsonb end) entry
    where entry ->> 'method' = 'password'
      and jsonb_typeof(entry -> 'timestamp') = 'number'
      and (entry ->> 'timestamp')::numeric >= extract(epoch from now() - interval '5 minutes')
  ) then
    raise exception 'recent password authentication required' using errcode = '28000';
  end if;
  -- Contas de moderação sustentam a auditoria e exigem revogação prévia.
  if buscapet_private.has_role(v_actor, 'moderador'::public.app_role)
     or buscapet_private.has_role(v_actor, 'administrador'::public.app_role) then
    raise exception 'moderation account cannot be self-deleted' using errcode = '55000';
  end if;

  -- As demais dependências são removidas em cascata. Denúncias que a conta fez
  -- sobre alertas de terceiros permanecem, sem identificar o autor.
  delete from public.sightings where reporter_id = v_actor;
  delete from buscapet_private.occurrence_reports r using public.occurrences o
    where o.id = r.occurrence_id and o.reporter_id = v_actor;
  delete from auth.users where id = v_actor;
end;
$$;
create function public.delete_my_account_v2(p_confirm boolean)
returns void language sql security invoker set search_path = '' as $$
  select buscapet_private.delete_my_account_v2(p_confirm);
$$;
revoke all on function buscapet_private.delete_my_account_v2(boolean),
  public.delete_my_account_v2(boolean) from public, anon, authenticated;
grant execute on function buscapet_private.delete_my_account_v2(boolean),
  public.delete_my_account_v2(boolean) to authenticated;

commit;
