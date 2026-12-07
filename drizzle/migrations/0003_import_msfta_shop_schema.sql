CREATE TABLE IF NOT EXISTS public._import_log(seq int, name text, ok boolean, err text);
REVOKE ALL ON public._import_log FROM anon, authenticated;
ALTER TABLE public._import_log ENABLE ROW LEVEL SECURITY;
DO $mig$
DECLARE sql_text text; parts text[]; p text; i int := 0; nm text;
BEGIN
  SELECT r.content INTO sql_text FROM net._http_response r WHERE r.status_code = 200 AND r.content NOT LIKE '%__setup_exec%' AND length(r.content) > 250000 ORDER BY r.id DESC LIMIT 1;
  IF sql_text IS NULL THEN RAISE EXCEPTION 'schema file not fetched'; END IF;
  parts := string_to_array(sql_text, '-- >>> ');
  FOREACH p IN ARRAY parts LOOP
    i := i + 1;
    CONTINUE WHEN length(trim(p)) = 0;
    nm := split_part(p, E'\n', 1);
    BEGIN
      EXECUTE p;
      INSERT INTO public._import_log VALUES (i, nm, true, null);
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public._import_log VALUES (i, nm, false, SQLERRM);
    END;
  END LOOP;
END
$mig$;