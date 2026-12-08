begin;

-- Perfil privado: nome e email continuam em profiles/Auth.
create table public.personal_profiles (
  owner_id uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  phone text check (phone ~ '^[1-9][0-9]{9,10}$'),
  contact_preference text not null default 'none' check (contact_preference in ('none','email','whatsapp')),
  updated_at timestamptz not null default now(),
  check (contact_preference <> 'whatsapp' or phone is not null)
);
alter table public.personal_profiles enable row level security;
revoke all on public.personal_profiles from public,anon,authenticated;
grant select,delete on public.personal_profiles to authenticated;
grant insert(phone,contact_preference) on public.personal_profiles to authenticated;
grant update(phone,contact_preference) on public.personal_profiles to authenticated;
create policy "own active personal profile" on public.personal_profiles for all to authenticated
using (owner_id=(select auth.uid()) and buscapet_private.is_active(owner_id))
with check (owner_id=(select auth.uid()) and buscapet_private.is_active(owner_id));
create trigger personal_profiles_updated before update on public.personal_profiles
for each row execute function public.set_updated_at();
create trigger buscapet_maintenance_write before insert or update or delete or truncate on public.personal_profiles
for each statement execute function buscapet_private.maintenance_reject_write();

-- Dados comerciais complementares; não duplicar nome/cidade/bairro de partner_profiles.
create table buscapet_private.business_details (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null unique references public.partner_profiles(user_id) on delete cascade,
  category text not null check (category in ('petshop','veterinary','grooming','boarding','training','other')),
  address text not null check (char_length(btrim(address)) between 8 and 200),
  phone text not null check (phone ~ '^55[1-9][0-9]{9,10}$'),
  website text check (char_length(website)<=200 and website ~* '^https?://[^[:space:]/@]+[.][^[:space:]/@]+(/[^[:space:]]*)?$'),
  description text not null check (char_length(btrim(description)) between 20 and 500),
  consented_at timestamptz not null default now()
);
alter table buscapet_private.business_details enable row level security;
revoke all on buscapet_private.business_details from public,anon,authenticated;
create trigger buscapet_maintenance_write before insert or update or delete or truncate on buscapet_private.business_details
for each statement execute function buscapet_private.maintenance_reject_write();

create function buscapet_private.save_business_v2(
  p_name text,p_category text,p_city text,p_region text,p_address text,
  p_phone text,p_website text,p_description text,p_consent boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_name text; v_id uuid;
begin
  if v_actor is null or not buscapet_private.is_active(v_actor) then
    raise exception 'active account required' using errcode='42501';
  end if;
  if p_consent is distinct from true or p_name is null
    or char_length(btrim(p_name)) not between 3 and 100
    or p_city is null or char_length(btrim(p_city)) not between 2 and 80
    or p_region is null or char_length(btrim(p_region)) not between 2 and 100 then
    raise exception 'invalid commercial profile or missing consent' using errcode='22023';
  end if;
  select full_name into v_name from public.profiles where id=v_actor for update;
  insert into public.partner_profiles(user_id,organization_type,public_name,city,region,responsible_name,status)
  values(v_actor,p_category,btrim(p_name),btrim(p_city),btrim(p_region),v_name,'pending')
  on conflict(user_id) do update set organization_type=excluded.organization_type,
    public_name=excluded.public_name,city=excluded.city,region=excluded.region,status='pending';
  insert into buscapet_private.business_details(partner_id,category,address,phone,website,description)
  values(v_actor,p_category,btrim(p_address),p_phone,nullif(btrim(p_website),''),btrim(p_description))
  on conflict(partner_id) do update set category=excluded.category,address=excluded.address,
    phone=excluded.phone,website=excluded.website,description=excluded.description,consented_at=now()
  returning id into v_id;
  return v_id;
end;
$$;
create function public.save_business_v2(
  p_name text,p_category text,p_city text,p_region text,p_address text,
  p_phone text,p_website text,p_description text,p_consent boolean
) returns uuid language sql security invoker set search_path='' as $$
 select buscapet_private.save_business_v2(p_name,p_category,p_city,p_region,p_address,p_phone,p_website,p_description,p_consent);
$$;

-- Projeção fixa: nunca expõe partner_id, responsável, CNPJ ou perfil pessoal.
create function buscapet_private.list_businesses_v2(p_own boolean)
returns table(id uuid,name text,category text,city text,region text,address text,phone text,website text,description text,status text)
language sql stable security definer set search_path='' as $$
  select d.id,p.public_name,d.category,p.city,p.region,d.address,d.phone,d.website,d.description,p.status
  from buscapet_private.business_details d join public.partner_profiles p on p.user_id=d.partner_id
  where buscapet_private.is_active(p.user_id)
    and ((p_own is true and p.user_id=auth.uid()) or (p_own is false and p.status='approved'))
  order by p.public_name,d.id;
$$;
create function public.list_businesses_v2(p_own boolean default false)
returns table(id uuid,name text,category text,city text,region text,address text,phone text,website text,description text,status text)
language sql stable security invoker set search_path='' as $$
  select * from buscapet_private.list_businesses_v2(p_own);
$$;
-- Anon não tem USAGE no schema privado. A leitura pública será exposta
-- por uma RPC dedicada de projeção fixa na integração da vitrine.
revoke all on function buscapet_private.save_business_v2(text,text,text,text,text,text,text,text,boolean),
 public.save_business_v2(text,text,text,text,text,text,text,text,boolean),
 buscapet_private.list_businesses_v2(boolean),public.list_businesses_v2(boolean) from public,anon,authenticated;
grant execute on function buscapet_private.save_business_v2(text,text,text,text,text,text,text,text,boolean),
 public.save_business_v2(text,text,text,text,text,text,text,text,boolean),
 buscapet_private.list_businesses_v2(boolean),public.list_businesses_v2(boolean) to authenticated;

-- Capa única por ocorrência, preservando fotos de avistamento.
alter table public.occurrence_photos add column is_cover boolean not null default false;
with ranked as (
  select id,row_number() over(partition by occurrence_id order by created_at,id) as position
  from public.occurrence_photos where occurrence_id is not null
)
update public.occurrence_photos p set is_cover=true from ranked r where p.id=r.id and r.position=1;
alter table public.occurrence_photos add constraint occurrence_cover_only
check (not is_cover or occurrence_id is not null);
create unique index occurrence_photos_single_cover_idx on public.occurrence_photos(occurrence_id) where is_cover;

create function buscapet_private.limit_occurrence_photos_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.occurrence_id is not null then
    perform 1 from public.occurrences where id=new.occurrence_id for update;
    if (select count(*) from public.occurrence_photos where occurrence_id=new.occurrence_id)>=5 then
      raise exception 'at most five occurrence photos' using errcode='23514';
    end if;
    if not exists(select 1 from public.occurrence_photos where occurrence_id=new.occurrence_id and is_cover) then
      new.is_cover:=true;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function buscapet_private.limit_occurrence_photos_v2() from public,anon,authenticated;
create trigger occurrence_photos_limit_and_cover before insert on public.occurrence_photos
for each row execute function buscapet_private.limit_occurrence_photos_v2();

-- O arquivo novo já precisa existir no Storage. Só os metadados participam
-- da transação SQL; o arquivo antigo não é apagado por esta operação.
create function buscapet_private.replace_occurrence_cover_v2(
  p_occurrence uuid,p_path text,p_mime text,p_bytes integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_old uuid; v_id uuid;
begin
  if v_actor is null or not buscapet_private.is_active(v_actor) then
    raise exception 'active account required' using errcode='42501';
  end if;
  perform 1 from public.occurrences where id=p_occurrence and reporter_id=v_actor
    and visibility<>'under_review' for update;
  if not found then raise exception 'occurrence not authorized' using errcode='42501'; end if;
  if p_path is null or p_path not like v_actor::text||'/%'
    or p_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp)$'
    or p_mime is null or p_mime not in ('image/jpeg','image/png','image/webp')
    or p_bytes is null or p_bytes not between 1 and 5242880 then
    raise exception 'invalid photo metadata' using errcode='22023';
  end if;
  if not buscapet_private.matches_owned_file(p_path,v_actor,p_mime,p_bytes) then
    raise exception 'owned file required' using errcode='42501';
  end if;
  select id into v_id from public.occurrence_photos where occurrence_id=p_occurrence and storage_path=p_path and is_cover;
  if found then return v_id; end if;
  select id into v_old from public.occurrence_photos where occurrence_id=p_occurrence
    order by is_cover desc,created_at,id limit 1;
  delete from public.occurrence_photos where id=v_old;
  insert into public.occurrence_photos(occurrence_id,uploaded_by,storage_path,mime_type,byte_size,is_cover)
  values(p_occurrence,v_actor,p_path,p_mime,p_bytes,true) returning id into v_id;
  return v_id;
end;
$$;
create function public.replace_occurrence_cover_v2(p_occurrence uuid,p_path text,p_mime text,p_bytes integer)
returns uuid language sql security invoker set search_path='' as $$
 select buscapet_private.replace_occurrence_cover_v2(p_occurrence,p_path,p_mime,p_bytes);
$$;
revoke all on function buscapet_private.replace_occurrence_cover_v2(uuid,text,text,integer),
 public.replace_occurrence_cover_v2(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function buscapet_private.replace_occurrence_cover_v2(uuid,text,text,integer),
 public.replace_occurrence_cover_v2(uuid,text,text,integer) to authenticated;

commit;
