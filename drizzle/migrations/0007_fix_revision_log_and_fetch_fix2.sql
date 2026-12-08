DO $f$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.log_content_revision()'::regprocedure);
  d := replace(d, 'FROM jsonb_each(to_jsonb(NEW))', 'FROM jsonb_each(to_jsonb(NEW)) AS e(k, v)');
  EXECUTE d;
END $f$;
SELECT net.http_get('https://cd20067e-37e4-418d-8ef0-008bfb4fb794.lovableproject.com/__l5e/assets-v1/26b9ffc9-08cf-4ae3-9262-a64999ec253c/msfta_fix2.sql', timeout_milliseconds := 30000);