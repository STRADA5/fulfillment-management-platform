-- Disposable HTTP rehearsal ONLY. PostgREST supplies signed claims as JSON;
-- retain the older individual-GUC path used by the native test adapter too.
-- This is NOT an application migration, new authorization or hosted change.
create or replace function auth.role() returns text language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),
  coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb->>'role',current_user);
$$;
