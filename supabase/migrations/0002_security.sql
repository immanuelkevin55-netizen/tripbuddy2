-- Row Level Security, guard triggers and the few SECURITY DEFINER entry points.
-- The app connects as the signed-in user (role "authenticated" + JWT claims), so these
-- rules are the real authorisation layer; the UI only hides what the database already refuses.

create or replace function public.is_trip_member(p_trip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members where trip_id = p_trip and user_id = auth.uid())
$$;
create or replace function public.is_trip_organiser(p_trip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trips where id = p_trip and organiser_id = auth.uid())
$$;
create or replace function public.my_member_id(p_trip uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from trip_members where trip_id = p_trip and user_id = auth.uid()
$$;
create or replace function public.is_active_member(p_trip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members where trip_id = p_trip and user_id = auth.uid()
                 and status not in ('declined','withdrawn'))
$$;
create or replace function public.trip_writable(p_trip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trips where id = p_trip and closed_at is null)
$$;
create or replace function public.shares_trip(p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members a join trip_members b on a.trip_id = b.trip_id
                 where a.user_id = auth.uid() and b.user_id = p_profile)
$$;
create or replace function public.can_view_folder(p_folder uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from media_folders f where f.id = p_folder and is_trip_member(f.trip_id))
     and (is_trip_organiser((select trip_id from media_folders where id = p_folder))
       or (select owner_member_id from media_folders where id = p_folder) = my_member_id((select trip_id from media_folders where id = p_folder))
       or not exists (select 1 from media_permissions p join media_folders f on f.id = p.folder_id
                  where p.folder_id = p_folder and p.can_view = false
                    and (p.member_id is null or p.member_id = my_member_id(f.trip_id))))
$$;
create or replace function public.can_upload_to(p_folder uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from media_folders f where f.id = p_folder and is_active_member(f.trip_id) and (
      (f.kind = 'member' and f.owner_member_id = my_member_id(f.trip_id))
      or (f.kind in ('day','group') and can_view_folder(f.id))
      or exists (select 1 from media_permissions p where p.folder_id = f.id and p.can_upload
                 and (p.member_id is null or p.member_id = my_member_id(f.trip_id)))))
$$;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- 1. Enable RLS everywhere; default member read + closed-trip write lock -------------------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  -- tables every trip member may read
  foreach t in array array['trip_settings','trip_stages','trip_members','participation_responses','date_options','date_votes',
    'destination_options','destination_votes','budget_categories','budget_items','member_contributions','payment_records',
    'refunds','bookings','booking_documents','itinerary_days','itinerary_activities','tasks','task_assignments','checklist_items',
    'announcements','expense_participants','expense_receipts','settlements','settlement_transactions',
    'media_folders','media_permissions','media_favourites','trip_feedback','ai_action_logs','audit_logs'] loop
    execute format('create policy member_read on public.%I for select using (public.is_trip_member(trip_id))', t);
  end loop;
  -- tables only the organiser may write
  foreach t in array array['trip_settings','trip_stages','trip_invitations','date_options','budget_categories','budget_items',
    'member_contributions','refunds','bookings','booking_documents','itinerary_days','itinerary_activities','tasks',
    'task_assignments','announcements','settlements','settlement_transactions','media_folders','media_permissions',
    'destination_options','checklists','checklist_items','payment_records','expense_participants','expense_receipts','media_files'] loop
    execute format('create policy organiser_write on public.%I for all using (public.is_trip_organiser(trip_id)) with check (public.is_trip_organiser(trip_id))', t);
  end loop;
  -- closed trips are a read-only archive (feedback, notifications, AI chat and audit stay open)
  foreach t in array array['trip_settings','trip_stages','trip_members','trip_invitations','participation_responses','consent_records',
    'member_preferences','preference_answers','date_options','date_votes','destination_options','destination_votes',
    'budget_categories','budget_items','member_contributions','payment_records','refunds','bookings','booking_documents',
    'itinerary_days','itinerary_activities','tasks','task_assignments','checklists','checklist_items','announcements',
    'expenses','expense_participants','expense_receipts','settlements','media_folders','media_permissions'] loop
    execute format('create policy archive_ins on public.%I as restrictive for insert with check (public.trip_writable(trip_id))', t);
    execute format('create policy archive_upd on public.%I as restrictive for update using (public.trip_writable(trip_id))', t);
    execute format('create policy archive_del on public.%I as restrictive for delete using (public.trip_writable(trip_id))', t);
  end loop;
end $$;

-- 2. Table-specific policies --------------------------------------------------------------
create policy profiles_read on profiles for select using (id = auth.uid() or shares_trip(id));
create policy profiles_insert on profiles for insert with check (id = auth.uid());
create policy profiles_update on profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy trips_read on trips for select using (organiser_id = auth.uid() or is_trip_member(id));
create policy trips_insert on trips for insert with check (organiser_id = auth.uid());
create policy trips_update on trips for update using (organiser_id = auth.uid() and closed_at is null) with check (organiser_id = auth.uid());

-- (own row / organiser spelled out so INSERT ... RETURNING works before the membership helper can see the new row)
create policy members_read_own on trip_members for select using (user_id = auth.uid() or is_trip_organiser(trip_id));
create policy members_insert on trip_members for insert with check (is_trip_organiser(trip_id));
create policy members_update on trip_members for update using (user_id = auth.uid() or is_trip_organiser(trip_id))
  with check (user_id = auth.uid() or is_trip_organiser(trip_id));

create policy responses_insert on participation_responses for insert with check (member_id = my_member_id(trip_id));

create policy consent_read on consent_records for select using (member_id = my_member_id(trip_id) or is_trip_organiser(trip_id));
create policy consent_insert on consent_records for insert with check (member_id = my_member_id(trip_id));
-- consent records are append-only: no update/delete policy exists.

create policy prefs_read on member_preferences for select using (member_id = my_member_id(trip_id) or is_trip_organiser(trip_id));
create policy prefs_write on member_preferences for all using (member_id = my_member_id(trip_id)) with check (member_id = my_member_id(trip_id));
create policy answers_read on preference_answers for select using (is_trip_organiser(trip_id) or exists
  (select 1 from member_preferences p where p.id = preference_id and p.member_id = my_member_id(preference_answers.trip_id)));
create policy answers_write on preference_answers for all using (exists
  (select 1 from member_preferences p where p.id = preference_id and p.member_id = my_member_id(preference_answers.trip_id)))
  with check (exists (select 1 from member_preferences p where p.id = preference_id and p.member_id = my_member_id(preference_answers.trip_id)));

create policy date_votes_write on date_votes for all using (member_id = my_member_id(trip_id)) with check (member_id = my_member_id(trip_id) and is_active_member(trip_id));
create policy dest_votes_write on destination_votes for all using (member_id = my_member_id(trip_id)) with check (member_id = my_member_id(trip_id) and is_active_member(trip_id));
create policy dest_suggest on destination_options for insert with check (suggested_by = my_member_id(trip_id) and is_active_member(trip_id) and not is_final);

create policy invitations_read on trip_invitations for select using (is_trip_organiser(trip_id));

create policy payments_submit on payment_records for insert
  with check (member_id = my_member_id(trip_id) and submitted_by = auth.uid() and status = 'submitted');

create policy tasks_assignee_update on tasks for update using (exists
  (select 1 from task_assignments a where a.task_id = id and a.member_id = my_member_id(tasks.trip_id)));

create policy checklists_read on checklists for select using (is_trip_member(trip_id) and (member_id is null or member_id = my_member_id(trip_id) or is_trip_organiser(trip_id)));
create policy checklists_own on checklists for all using (member_id = my_member_id(trip_id)) with check (member_id = my_member_id(trip_id));
create policy checklist_items_own on checklist_items for all using (exists
  (select 1 from checklists c where c.id = checklist_id and c.member_id = my_member_id(checklist_items.trip_id)))
  with check (exists (select 1 from checklists c where c.id = checklist_id and c.member_id = my_member_id(checklist_items.trip_id)));

create policy notifications_read on notifications for select using (user_id = auth.uid());
create policy notifications_update on notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy expenses_insert on expenses for insert with check (created_by = auth.uid() and is_active_member(trip_id));
-- Personal expenses are private to whoever recorded them (not even the organiser sees them).
create policy expenses_read on expenses for select using (is_trip_member(trip_id) and (kind = 'group' or created_by = auth.uid()));
create policy expenses_update on expenses for update
  using (created_by = auth.uid() or (kind = 'group' and is_trip_organiser(trip_id)))
  with check (created_by = auth.uid() or (kind = 'group' and is_trip_organiser(trip_id)));
create policy expense_parts_write on expense_participants for all using (exists
  (select 1 from expenses e where e.id = expense_id and e.created_by = auth.uid()))
  with check (exists (select 1 from expenses e where e.id = expense_id and e.created_by = auth.uid()));
create policy expense_receipts_insert on expense_receipts for insert with check (uploaded_by = auth.uid() and exists
  (select 1 from expenses e where e.id = expense_id and e.created_by = auth.uid()));

create policy settlement_tx_payee on settlement_transactions for update using (to_member_id = my_member_id(trip_id))
  with check (to_member_id = my_member_id(trip_id));

create policy media_read on media_files for select using (is_trip_member(trip_id) and can_view_folder(folder_id));
create policy media_upload on media_files for insert with check (uploader_member_id = my_member_id(trip_id) and can_upload_to(folder_id) and trip_writable(trip_id));
create policy media_update on media_files for update using (uploader_member_id = my_member_id(trip_id)) with check (uploader_member_id = my_member_id(trip_id));
create policy media_fav_write on media_favourites for all using (member_id = my_member_id(trip_id)) with check (member_id = my_member_id(trip_id));

create policy feedback_write on trip_feedback for all using (member_id = my_member_id(trip_id)) with check (member_id = my_member_id(trip_id));

create policy ai_conv_own on ai_conversations for all using (user_id = auth.uid()) with check (user_id = auth.uid() and is_trip_member(trip_id));
create policy ai_msg_own on ai_messages for all using (exists (select 1 from ai_conversations c where c.id = conversation_id and c.user_id = auth.uid()))
  with check (exists (select 1 from ai_conversations c where c.id = conversation_id and c.user_id = auth.uid()));
create policy ai_actions_insert on ai_action_logs for insert with check (requested_by = auth.uid() and is_trip_member(trip_id));
create policy ai_actions_decide on ai_action_logs for update using (is_trip_organiser(trip_id)) with check (is_trip_organiser(trip_id));

-- audit log is append-only
create policy audit_insert on audit_logs for insert with check (actor_id = auth.uid() and is_trip_member(trip_id));

-- 3. Guard triggers (business rules that must hold whichever client writes) -----------------

-- Rule 2: nobody is "confirmed" without an accepted consent for the current terms version.
create or replace function public.guard_trip_member() returns trigger language plpgsql security definer set search_path = public as $$
declare v_terms int; v_org boolean;
begin
  select terms_version into v_terms from trips where id = new.trip_id;
  v_org := auth.uid() is null or is_trip_organiser(new.trip_id);
  if tg_op = 'INSERT' then
    if new.status = 'confirmed' and new.role <> 'organiser' then
      raise exception 'A member must confirm for themselves after accepting the trip terms';
    end if;
    return new;
  end if;
  if not v_org then
    if new.role is distinct from old.role or new.trip_id <> old.trip_id or new.user_id <> old.user_id then
      raise exception 'Only the organiser can change roles';
    end if;
  end if;
  if new.role <> 'organiser' and new.status = 'confirmed'
     and (old.status <> 'confirmed' or (old.needs_reconfirmation and not new.needs_reconfirmation)) then
    if not exists (select 1 from consent_records c where c.member_id = new.id and c.terms_version = v_terms and c.status = 'accepted') then
      raise exception 'Confirmation requires the member to accept the current trip terms (version %)', v_terms;
    end if;
    if auth.uid() is not null and new.user_id <> auth.uid() then
      raise exception 'Only the member can confirm their own participation';
    end if;
    new.needs_reconfirmation := false;
  end if;
  return new;
end $$;
create trigger trip_member_guard before insert or update on trip_members for each row execute function guard_trip_member();

-- Rule 3: changing dates, destination or budget after people confirmed re-opens consent.
create or replace function public.guard_trip_terms() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.organiser_id <> old.organiser_id then raise exception 'The primary organiser cannot be changed here'; end if;
  if old.closed_at is not null then raise exception 'This trip is closed and read-only'; end if;
  if new.destination is distinct from old.destination or new.start_date is distinct from old.start_date
     or new.end_date is distinct from old.end_date or new.budget_per_person is distinct from old.budget_per_person then
    new.terms_version := old.terms_version + 1;
    update trip_members set needs_reconfirmation = true
      where trip_id = new.id and status = 'confirmed' and role <> 'organiser';
  end if;
  return new;
end $$;
create trigger trip_terms_guard before update on trips for each row execute function guard_trip_terms();

-- Rule 10: a payment is only "verified" by the organiser, and verified amounts are immutable.
create or replace function public.guard_payment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'submitted' and (new.amount <> old.amount or new.member_id <> old.member_id) then
      raise exception 'A reviewed payment cannot be edited; reject it and record a new one';
    end if;
    if old.status = 'rejected' and new.status <> 'rejected' then raise exception 'A rejected payment cannot be revived'; end if;
  end if;
  if new.status = 'verified' and (tg_op = 'INSERT' or old.status <> 'verified') then
    if auth.uid() is not null and not is_trip_organiser(new.trip_id) then
      raise exception 'Only the organiser can verify a payment';
    end if;
    new.verified_by := coalesce(auth.uid(), new.verified_by);
    new.verified_at := coalesce(new.verified_at, now());
    if new.verified_by is null then raise exception 'A verified payment must record who verified it'; end if;
  end if;
  return new;
end $$;
create trigger payment_guard before insert or update on payment_records for each row execute function guard_payment();

-- Rule 10 again: "booked" needs a named person who verified it.
create or replace function public.guard_booking() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'booked' and (tg_op = 'INSERT' or old.status <> 'booked') then
    new.confirmed_by := coalesce(auth.uid(), new.confirmed_by);
    new.confirmed_at := coalesce(new.confirmed_at, now());
    if new.confirmed_by is null or coalesce(new.reference, '') = '' then
      raise exception 'Marking a booking as booked needs a booking reference and a verifying organiser';
    end if;
  end if;
  return new;
end $$;
create trigger booking_guard before insert or update on bookings for each row execute function guard_booking();

-- Rules 5 & 6: group expenses must be fully split; personal expenses have no participants.
create or replace function public.assert_expense_balanced(v_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare e record; v_sum int; v_n int;
begin
  select * into e from expenses where id = v_id;
  if not found then return; end if;
  select coalesce(sum(share),0)::int, count(*)::int into v_sum, v_n from expense_participants where expense_id = v_id;
  if e.kind = 'personal' and v_n > 0 then raise exception 'Personal expenses cannot be split with the group'; end if;
  if e.kind = 'group' and (v_n = 0 or v_sum <> e.amount) then
    raise exception 'Group expense "%" must be split exactly: shares total % but the amount is %', e.title, v_sum, e.amount;
  end if;
end $$;
create or replace function public.trg_expense_balanced() returns trigger language plpgsql as $$
begin perform assert_expense_balanced(new.id); return null; end $$;
create or replace function public.trg_expense_part_balanced() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then perform assert_expense_balanced(old.expense_id);
  else perform assert_expense_balanced(new.expense_id); end if;
  return null;
end $$;
create constraint trigger expense_balanced_a after insert or update on expenses deferrable initially deferred for each row execute function trg_expense_balanced();
create constraint trigger expense_balanced_b after insert or update or delete on expense_participants deferrable initially deferred for each row execute function trg_expense_part_balanced();

-- An approved settlement freezes the ledger it was computed from.
create or replace function public.guard_expense_after_settlement() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from settlements s where s.trip_id = new.trip_id and s.status = 'approved') then
    raise exception 'The final settlement is approved; expenses can no longer change';
  end if;
  return new;
end $$;
create trigger expense_settlement_guard before insert or update on expenses for each row execute function guard_expense_after_settlement();

-- 4. SECURITY DEFINER entry points ----------------------------------------------------------

create or replace function public.invitation_preview(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i record; t record; s record;
begin
  select * into i from trip_invitations where token = p_token and status <> 'revoked';
  if not found then return null; end if;
  select * into t from trips where id = i.trip_id and deleted_at is null;
  select * into s from trip_settings where trip_id = i.trip_id;
  if i.status = 'sent' and not i.is_open_link then
    update trip_invitations set status = 'viewed', viewed_at = now() where id = i.id;
  end if;
  return jsonb_build_object('trip_id', t.id, 'name', t.name, 'destination', t.destination, 'start_city', t.start_city,
    'start_date', t.start_date, 'end_date', t.end_date, 'duration_days', t.duration_days, 'budget_per_person', t.budget_per_person,
    'trip_type', t.trip_type, 'theme', t.theme, 'closed', t.closed_at is not null, 'is_sample', t.is_sample,
    'organiser', (select full_name from profiles where id = t.organiser_id), 'invited_name', i.invited_name,
    'rsvp_deadline', s.rsvp_deadline, 'allow_family', coalesce(s.allow_family, false),
    'already_member', exists (select 1 from trip_members where trip_id = t.id and user_id = auth.uid()));
end $$;

create or replace function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare i record; v_member uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to join this trip'; end if;
  select * into i from trip_invitations where token = p_token and status <> 'revoked' for update;
  if not found then raise exception 'This invitation link is not valid any more'; end if;
  if not trip_writable(i.trip_id) then raise exception 'This trip is closed'; end if;
  select id into v_member from trip_members where trip_id = i.trip_id and user_id = auth.uid();
  if v_member is not null then return i.trip_id; end if;
  if not i.is_open_link and i.status = 'accepted' then raise exception 'This personal invitation has already been used'; end if;
  insert into trip_members (trip_id, user_id, status) values (i.trip_id, auth.uid(), 'viewed') returning id into v_member;
  insert into participation_responses (trip_id, member_id, status, note) values (i.trip_id, v_member, 'viewed', 'Joined through invitation link');
  insert into media_folders (trip_id, name, kind, owner_member_id, position)
  values (i.trip_id, (select full_name from profiles where id = auth.uid()), 'member', v_member, 100);
  if not i.is_open_link then
    update trip_invitations set status = 'accepted', accepted_by = auth.uid(), accepted_at = now() where id = i.id;
  end if;
  return i.trip_id;
end $$;

create or replace function public.app_notify(p_trip uuid, p_user uuid, p_kind text, p_title text, p_body text,
  p_channel text default 'in_app', p_delivery text default 'delivered') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_trip_member(p_trip) then raise exception 'Not a member of this trip'; end if;
  if not exists (select 1 from trip_members where trip_id = p_trip and user_id = p_user) then return; end if;
  insert into notifications (trip_id, user_id, kind, title, body, channel, delivery_status)
  values (p_trip, p_user, p_kind, p_title, p_body, p_channel, p_delivery);
end $$;

-- Aggregated preferences: members see totals, never each other's individual answers.
create or replace function public.trip_preference_counts(p_trip uuid) returns table(category text, option text, votes int)
language sql stable security definer set search_path = public as $$
  select a.category, a.option, count(*)::int from preference_answers a
  where a.trip_id = p_trip and is_trip_member(p_trip) group by 1, 2
$$;
create or replace function public.trip_preference_budgets(p_trip uuid) returns table(member_id uuid, budget_min int, budget_max int, has_restrictions boolean)
language sql stable security definer set search_path = public as $$
  select p.member_id, p.budget_min, p.budget_max, coalesce(p.restrictions, '') <> ''
  from member_preferences p where p.trip_id = p_trip and is_trip_member(p_trip)
$$;

grant execute on all functions in schema public to authenticated;
grant execute on function public.invitation_preview(text) to anon;
