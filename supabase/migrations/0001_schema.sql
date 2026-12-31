-- Trip Buddy schema. All money is stored in minor units (paise) as integers.
-- "users" from the brief is Supabase's auth.users; profiles extends it 1:1.

create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text,
  phone text,
  avatar_color text not null default '#5b7a6a',
  notification_prefs jsonb not null default '{"in_app":true,"email":true,"whatsapp":false}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (length(name) between 2 and 120),
  start_city text not null,
  trip_type text not null default 'friends',
  transport_mode text,
  duration_days int not null default 3 check (duration_days between 1 and 60),
  accommodation_pref text,
  budget_per_person int not null default 0 check (budget_per_person >= 0),
  expected_members int not null default 2 check (expected_members between 1 and 200),
  special_instructions text,
  organiser_id uuid not null references public.profiles(id),
  stage text not null default 'invite' check (stage in
    ('create','invite','preferences','decide','budget','plan','bookings','ready','live','settle','memories','closed')),
  destination text,
  start_date date,
  end_date date,
  depart_note text,
  terms_version int not null default 1,
  theme text not null default 'neutral' check (theme in ('neutral','hill','beach','adventure','city')),
  currency text not null default 'INR',
  is_sample boolean not null default false,
  simulated_now timestamptz, -- sample trips only: fixed clock for Live Mode previews
  itinerary_published_at timestamptz,
  itinerary_dirty boolean not null default false, -- edited since it was last published
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index trips_organiser_idx on public.trips(organiser_id);

create table public.trip_settings (
  trip_id uuid primary key references public.trips(id) on delete cascade,
  rsvp_deadline date,
  confirmation_deadline date,
  advance_deadline date,
  cancellation_deadline date,
  final_payment_deadline date,
  min_participants int not null default 2,
  allow_family boolean not null default false,
  advance_amount int not null default 0 check (advance_amount >= 0),
  instalments int not null default 1 check (instalments between 1 and 6),
  contingency_pct int not null default 5 check (contingency_pct between 0 and 50),
  cancellation_policy text,
  conditions text,
  updated_at timestamptz not null default now()
);

create table public.trip_stages (
  trip_id uuid not null references public.trips(id) on delete cascade,
  stage_key text not null,
  position int not null,
  status text not null default 'pending' check (status in ('pending','active','done')),
  started_at timestamptz,
  completed_at timestamptz,
  primary key (trip_id, stage_key)
);

create table public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  role text not null default 'member' check (role in ('organiser','member')),
  status text not null default 'invited' check (status in
    ('invited','viewed','interested','tentative','confirmed','declined','withdrawn')),
  needs_reconfirmation boolean not null default false,
  companions int not null default 0 check (companions between 0 and 10),
  availability_note text,
  special_requirements text,
  share_location_until timestamptz, -- opt-in, time-limited
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trip_id, user_id)
);
create unique index one_organiser_per_trip on public.trip_members(trip_id) where role = 'organiser';
create index trip_members_user_idx on public.trip_members(user_id);

create table public.trip_invitations (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  token text not null unique,
  invited_name text,
  email text,
  status text not null default 'sent' check (status in ('sent','viewed','accepted','revoked')),
  is_open_link boolean not null default false, -- reusable group link
  email_delivery text not null default 'not_sent',
  created_by uuid not null references public.profiles(id),
  accepted_by uuid references public.profiles(id),
  viewed_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index trip_invitations_trip_idx on public.trip_invitations(trip_id);

create table public.participation_responses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  status text not null,
  note text,
  created_at timestamptz not null default now()
);
create index participation_responses_trip_idx on public.participation_responses(trip_id, member_id);

create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  terms_version int not null,
  status text not null check (status in ('accepted','declined')),
  snapshot jsonb not null, -- exactly what the member was shown
  created_at timestamptz not null default now()
);
create index consent_trip_member_idx on public.consent_records(trip_id, member_id, terms_version);

create table public.member_preferences (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  budget_min int, budget_max int,
  comfort_over_cost boolean not null default false,
  prefers_economy boolean not null default false,
  likes text, dislikes text,
  restrictions text, -- accessibility / medical / safety needs: never outvoted
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id)
);
create table public.preference_answers (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  preference_id uuid not null references public.member_preferences(id) on delete cascade,
  category text not null check (category in ('travel','accommodation','activity','food')),
  option text not null,
  unique (preference_id, category, option)
);
create index preference_answers_trip_idx on public.preference_answers(trip_id);

create table public.date_options (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  start_date date not null, end_date date not null,
  label text,
  is_final boolean not null default false,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create table public.date_votes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  date_option_id uuid not null references public.date_options(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  vote text not null check (vote in ('available','unavailable','prefer_other','flexible')),
  comment text,
  updated_at timestamptz not null default now(),
  unique (date_option_id, member_id)
);
create table public.destination_options (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null,
  description text,
  kind text not null default 'hill' check (kind in ('hill','beach','adventure','city','nature','other')),
  distance_km int, travel_hours numeric(4,1),
  est_cost_per_person int, -- organiser's estimate, not a quote
  season_note text,
  tags text[] not null default '{}',
  is_final boolean not null default false,
  suggested_by uuid references public.trip_members(id),
  created_at timestamptz not null default now()
);
create table public.destination_votes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  destination_option_id uuid not null references public.destination_options(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  rank int not null check (rank between 1 and 10),
  comment text,
  updated_at timestamptz not null default now(),
  unique (destination_option_id, member_id)
);

create table public.budget_categories (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null, position int not null default 0,
  unique (trip_id, name)
);
create table public.budget_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  category_id uuid not null references public.budget_categories(id) on delete cascade,
  description text not null,
  estimated int not null default 0 check (estimated >= 0),
  quoted int check (quoted >= 0),
  actual int check (actual >= 0),
  amount_stage text not null default 'estimated' check (amount_stage in ('estimated','quoted','approved','booked','paid')),
  is_group boolean not null default true,
  split_method text not null default 'equal' check (split_method in ('equal','selected','custom','percentage','personal')),
  responsible_member_id uuid references public.trip_members(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index budget_items_trip_idx on public.budget_items(trip_id);

create table public.member_contributions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  label text not null,
  kind text not null default 'advance' check (kind in ('advance','final')),
  amount_due int not null check (amount_due >= 0),
  due_date date,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create index member_contributions_trip_idx on public.member_contributions(trip_id, member_id);

create table public.payment_records (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id),
  contribution_id uuid references public.member_contributions(id),
  amount int not null check (amount > 0),
  method text not null default 'upi' check (method in ('upi','bank_transfer','cash','card','gateway','other')),
  reference text,
  paid_on date not null default current_date,
  proof_path text, proof_filename text,
  status text not null default 'submitted' check (status in ('submitted','verified','rejected')),
  note text,
  submitted_by uuid not null references public.profiles(id),
  verified_by uuid references public.profiles(id),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index payment_records_trip_idx on public.payment_records(trip_id, member_id);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id),
  amount int not null check (amount > 0),
  reason text,
  status text not null default 'pending' check (status in ('pending','paid','cancelled','retained')), -- retained = kept under the cancellation policy
  reference text,
  created_by uuid not null references public.profiles(id),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  type text not null default 'other' check (type in ('accommodation','vehicle','activity','ticket','restaurant','other')),
  title text not null,
  supplier_name text, supplier_contact text,
  reference text,
  amount int not null default 0, advance_paid int not null default 0,
  payment_deadline date,
  status text not null default 'researching' check (status in
    ('researching','quote_received','awaiting_approval','approved','booked','cancelled')),
  cancellation_terms text, notes text,
  approved_by uuid references public.profiles(id),
  confirmed_by uuid references public.profiles(id), -- who manually verified "booked"
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.booking_documents (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  path text not null, filename text not null,
  uploaded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.itinerary_days (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  day_number int not null, date date, title text,
  unique (trip_id, day_number)
);
create table public.itinerary_activities (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  day_id uuid not null references public.itinerary_days(id) on delete cascade,
  title text not null,
  start_time time, end_time time,
  location text, travel_minutes int default 0,
  est_cost int not null default 0,
  booking_required boolean not null default false,
  responsible_member_id uuid references public.trip_members(id),
  notes text,
  locked boolean not null default false,
  source text not null default 'manual' check (source in ('manual','ai','template')),
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index itinerary_activities_day_idx on public.itinerary_activities(day_id, position);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null, description text,
  due_date date, remind_at date,
  status text not null default 'todo' check (status in ('todo','doing','done')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.task_assignments (
  trip_id uuid not null references public.trips(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  primary key (task_id, member_id)
);

create table public.checklists (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid references public.trip_members(id) on delete cascade, -- null = trip template
  title text not null default 'Packing list',
  created_at timestamptz not null default now()
);
create unique index one_checklist_per_member on public.checklists(trip_id, member_id) where member_id is not null;
create unique index one_template_per_trip on public.checklists(trip_id) where member_id is null;
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  checklist_id uuid not null references public.checklists(id) on delete cascade,
  label text not null, category text not null default 'General',
  done boolean not null default false, position int not null default 0
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'info',
  title text not null, body text,
  channel text not null default 'in_app' check (channel in ('in_app','email','whatsapp')),
  delivery_status text not null default 'delivered' check (delivery_status in ('delivered','sent','not_configured','failed')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null, body text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null,
  amount int not null check (amount > 0),
  spent_at timestamptz not null default now(),
  paid_by_member_id uuid not null references public.trip_members(id),
  paid_from_pool boolean not null default false, -- paid out of collected advances
  category text not null default 'Miscellaneous',
  kind text not null default 'group' check (kind in ('group','personal')),
  split_method text not null default 'equal' check (split_method in ('equal','selected','custom','percentage','personal')),
  notes text,
  created_by uuid not null references public.profiles(id),
  voided_at timestamptz, void_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not (kind = 'personal' and paid_from_pool))
);
create index expenses_trip_idx on public.expenses(trip_id, spent_at);
create table public.expense_participants (
  trip_id uuid not null references public.trips(id) on delete cascade,
  expense_id uuid not null references public.expenses(id) on delete cascade,
  member_id uuid not null references public.trip_members(id),
  share int not null check (share >= 0),
  primary key (expense_id, member_id)
);
create table public.expense_receipts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  expense_id uuid not null references public.expenses(id) on delete cascade,
  path text not null, filename text not null,
  uploaded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','approved','superseded')),
  snapshot jsonb not null, -- balances at computation time
  computed_by uuid not null references public.profiles(id),
  approved_by uuid references public.profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.settlement_transactions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  settlement_id uuid not null references public.settlements(id) on delete cascade,
  from_member_id uuid not null references public.trip_members(id),
  to_member_id uuid not null references public.trip_members(id),
  amount int not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','paid')),
  marked_paid_at timestamptz, marked_paid_by uuid references public.profiles(id)
);

create table public.media_folders (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('day','group','member')),
  owner_member_id uuid references public.trip_members(id) on delete cascade,
  position int not null default 0
);
create table public.media_permissions (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  folder_id uuid not null references public.media_folders(id) on delete cascade,
  member_id uuid references public.trip_members(id) on delete cascade, -- null = all members
  can_view boolean not null default true,
  can_upload boolean not null default false
);
create unique index media_permissions_uniq on public.media_permissions(folder_id, coalesce(member_id, '00000000-0000-0000-0000-000000000000'));
create table public.media_files (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  folder_id uuid not null references public.media_folders(id) on delete cascade,
  uploader_member_id uuid not null references public.trip_members(id),
  path text not null, filename text not null,
  mime text not null, size_bytes bigint not null,
  sha256 text not null,
  caption text,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index media_dedupe on public.media_files(trip_id, sha256) where deleted_at is null;
create table public.media_favourites (
  trip_id uuid not null references public.trips(id) on delete cascade,
  media_id uuid not null references public.media_files(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  primary key (media_id, member_id)
);

create table public.trip_feedback (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null references public.trip_members(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  feedback text, highlights text, improvements text,
  created_at timestamptz not null default now(),
  unique (member_id)
);

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (trip_id, user_id)
);
create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  engine text, -- 'claude' or 'offline'
  created_at timestamptz not null default now()
);
create table public.ai_action_logs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  requested_by uuid not null references public.profiles(id),
  action_type text not null,
  summary text not null,
  payload jsonb not null default '{}',
  status text not null default 'pending_approval' check (status in
    ('recommended','pending_approval','approved','rejected','executed','failed')),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  result text,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  entity text not null, entity_id uuid,
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_trip_idx on public.audit_logs(trip_id, created_at desc);

-- updated_at triggers
do $$ declare t text; begin
  foreach t in array array['profiles','trips','trip_settings','trip_members','member_preferences','date_votes',
    'destination_votes','budget_items','bookings','itinerary_activities','tasks','expenses'] loop
    execute format('create trigger %I_updated before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- A profile is created for every auth user.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email, avatar_color)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email,'Traveller'), '@', 1)),
          new.email,
          coalesce(new.raw_user_meta_data->>'avatar_color', '#5b7a6a'))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
