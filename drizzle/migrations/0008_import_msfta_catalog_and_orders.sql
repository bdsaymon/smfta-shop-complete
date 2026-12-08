DO $mig$
DECLARE sql_text text; parts text[]; p text; i int := 200; nm text; body text;
BEGIN
  SELECT r.content INTO sql_text FROM net._http_response r WHERE r.status_code = 200 AND r.content LIKE '-- >>> fix2 seed%' ORDER BY r.id DESC LIMIT 1;
  IF sql_text IS NULL THEN RAISE EXCEPTION 'fix2 not fetched'; END IF;
  parts := string_to_array(sql_text, '-- >>> ');
  FOREACH p IN ARRAY parts LOOP
    i := i + 1;
    CONTINUE WHEN length(trim(p)) = 0;
    nm := split_part(p, E'\n', 1);
    body := substr(p, length(nm) + 2);
    BEGIN
      EXECUTE body;
      INSERT INTO public._import_log VALUES (i, nm, true, null);
    EXCEPTION WHEN OTHERS THEN
      INSERT INTO public._import_log VALUES (i, nm, false, SQLERRM);
    END;
  END LOOP;
END
$mig$;