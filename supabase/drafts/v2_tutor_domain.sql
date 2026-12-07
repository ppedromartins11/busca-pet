-- Sprint 02.1: domínio do tutor. Candidato de migration para validação local.
begin;

create table public.pet_cards (
  pet_id uuid primary key references public.pets(id) on delete cascade,
  birth_date date,
  weight_kg numeric(5,2) check (weight_kg > 0 and weight_kg <= 999.99),
  microchip text not null default '' check (char_length(microchip) <= 40),
  vaccines text not null default '' check (char_length(vaccines) <= 500),
  allergies text not null default '' check (char_length(allergies) <= 500),
  medications text not null default '' check (char_length(medications) <= 500),
  notes text not null default '' check (char_length(notes) <= 600),
  updated_at timestamptz not null default now()
);

create table public.care_events (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.pets(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 100),
  category text not null check (category in ('vaccination','vet','grooming','medication','other')),
  date date not null,
  notes text not null default '' check (char_length(notes) <= 300),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index care_events_pet_date_idx on public.care_events(pet_id, date);

create table public.favorites (
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  occurrence_id uuid not null references public.occurrences(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, occurrence_id)
);
create index favorites_occurrence_idx on public.favorites(occurrence_id);

alter table public.pet_cards enable row level security;
alter table public.care_events enable row level security;
alter table public.favorites enable row level security;
revoke all on public.pet_cards, public.care_events, public.favorites from public, anon, authenticated;
grant select, delete on public.pet_cards, public.care_events, public.favorites to authenticated;
grant insert (pet_id,birth_date,weight_kg,microchip,vaccines,allergies,medications,notes) on public.pet_cards to authenticated;
grant update (birth_date,weight_kg,microchip,vaccines,allergies,medications,notes) on public.pet_cards to authenticated;
grant insert (pet_id,title,category,date,notes) on public.care_events to authenticated;
grant update (title,category,date,notes,completed_at) on public.care_events to authenticated;
grant insert (occurrence_id) on public.favorites to authenticated;

-- pets já tem RLS por proprietário ativo. A condição explícita também
-- impede acesso caso grants de leitura de pets sejam ampliados futuramente.
create policy "own active pet card" on public.pet_cards for all to authenticated
using (exists (select 1 from public.pets p where p.id = pet_cards.pet_id
  and p.owner_id = (select auth.uid()) and buscapet_private.is_active(p.owner_id)))
with check (exists (select 1 from public.pets p where p.id = pet_cards.pet_id
  and p.owner_id = (select auth.uid()) and buscapet_private.is_active(p.owner_id)));

create policy "own active pet care" on public.care_events for all to authenticated
using (exists (select 1 from public.pets p where p.id = care_events.pet_id
  and p.owner_id = (select auth.uid()) and buscapet_private.is_active(p.owner_id)))
with check (exists (select 1 from public.pets p where p.id = care_events.pet_id
  and p.owner_id = (select auth.uid()) and buscapet_private.is_active(p.owner_id)));

create policy "read own public favorites" on public.favorites for select to authenticated
using (owner_id = (select auth.uid()) and buscapet_private.is_active(owner_id)
  and exists (select 1 from public.public_occurrences o where o.id = favorites.occurrence_id));
create policy "add own public favorite" on public.favorites for insert to authenticated
with check (owner_id = (select auth.uid()) and buscapet_private.is_active(owner_id)
  and exists (select 1 from public.public_occurrences o where o.id = favorites.occurrence_id));
create policy "remove own favorite" on public.favorites for delete to authenticated
using (owner_id = (select auth.uid()) and buscapet_private.is_active(owner_id));

create trigger pet_cards_set_updated_at before update on public.pet_cards
for each row execute function public.set_updated_at();

create trigger buscapet_maintenance_write before insert or update or delete or truncate on public.pet_cards
for each statement execute function buscapet_private.maintenance_reject_write();
create trigger buscapet_maintenance_write before insert or update or delete or truncate on public.care_events
for each statement execute function buscapet_private.maintenance_reject_write();
create trigger buscapet_maintenance_write before insert or update or delete or truncate on public.favorites
for each statement execute function buscapet_private.maintenance_reject_write();

commit;
