-- Run this once in Supabase → SQL Editor, after 063.
--
-- Lifts the lock on auto-applied templates (049). Until now a template that a
-- super admin set to auto-apply to client requests became super-admin only,
-- even for the PM who made it. Now its creator can keep editing it: details,
-- tasks and files.
--
-- Still super-admin only:
--   * turning auto-apply on or off (a trigger below refuses anyone else);
--   * deleting an auto-applied template (the delete rule is unchanged), since
--     that would quietly stop client requests getting a template.
-- Everything else about who edits what is as 049 and 063 left it: PMs edit the
-- templates they created, for clients they have access to; super admins edit
-- any.

-- The template itself.
drop policy if exists "Staff can edit their own templates" on project_templates;
create policy "Staff can edit their own templates"
  on project_templates for update
  using (public.is_editor() and created_by = auth.uid())
  with check (
    public.is_editor()
    and created_by = auth.uid()
    and (client_id is null or public.has_client_access(client_id))
  );

-- Its tasks (the template-task rules all go through this).
create or replace function public.owns_editable_template(p_template uuid)
returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from project_templates
    where id = p_template and created_by = auth.uid()
  ) and public.is_editor();
$$;

-- Auto-apply stays a super-admin switch. The update rule above can't tell a
-- change to is_default from any other edit, so a trigger guards it. Running
-- SQL here in the editor (no signed-in user) is still allowed.
create or replace function public.guard_template_auto_apply()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.is_default is distinct from old.is_default
     and auth.uid() is not null
     and not public.is_super_admin() then
    raise exception 'Only a super admin can turn auto-apply on or off.' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_template_auto_apply on project_templates;
create trigger guard_template_auto_apply
  before update on project_templates
  for each row execute function public.guard_template_auto_apply();
