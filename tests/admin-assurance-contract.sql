-- Isolated specification only. No public objects, Auth users, grants or policies.
-- Real implementations must derive these inputs from trusted server state.
begin;
create temporary table assurance_cases (
  scenario text primary key, eligible boolean, scope_ok boolean, session_live boolean,
  recovery boolean, enrolled boolean, enrollment_approved boolean, assurance text,
  current_totp boolean, expected text, privileged boolean
) on commit drop;

insert into assurance_cases values
  ('unassigned',true,false,true,false,true,false,'aal2',true,'deny',false),
  ('disabled',false,true,true,false,true,false,'aal2',true,'deny',false),
  ('revoked',true,true,false,false,true,false,'aal2',true,'deny',false),
  ('recovery',true,true,true,true,true,false,'aal2',true,'deny',false),
  ('unknown',null,true,true,false,true,false,'aal2',true,'deny',false),
  ('factor unknown',true,true,true,false,null,true,'aal1',false,'deny',false),
  ('missing approval',true,true,true,false,false,false,'aal1',false,'deny',false),
  ('new device setup',true,true,true,false,false,true,'aal1',false,'enroll',false),
  ('password only',true,true,true,false,true,false,'aal1',false,'challenge',false),
  ('wrong factor',true,true,true,false,true,false,'aal2',false,'challenge',false),
  ('unknown assurance',true,true,true,false,true,false,null,true,'deny',false),
  ('factor removed',true,true,true,false,false,false,'aal2',true,'deny',false),
  ('verified',true,true,true,false,true,false,'aal2',true,'verified',true);

do $contract$
begin
  if exists (
    with decisions as (
      select *, case
        when (eligible and scope_ok and session_live and not recovery
              and assurance in ('aal1','aal2')) is not true then 'deny'
        when enrolled and assurance='aal2' and current_totp then 'verified'
        when enrolled then 'challenge'
        when enrolled is false and enrollment_approved and assurance='aal1' then 'enroll'
        else 'deny'
      end as decision
      from assurance_cases
    )
    select from decisions where decision is distinct from expected
       or (decision='verified') is distinct from privileged
  ) then raise exception 'Administrator assurance contract failed'; end if;
end $contract$;
rollback;
