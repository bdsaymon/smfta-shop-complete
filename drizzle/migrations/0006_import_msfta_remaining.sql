DO $mig$
DECLARE sql_text text; parts text[]; p text; i int := 100; nm text; body text;
BEGIN
  SELECT r.content INTO sql_text FROM net._http_response r WHERE r.status_code = 200 AND r.content LIKE 'CREATE UNIQUE INDEX IF NOT EXISTS products_slug_key%' ORDER BY r.id DESC LIMIT 1;
  IF sql_text IS NULL THEN RAISE EXCEPTION 'fix file not fetched'; END IF;
  parts := string_to_array(sql_text, '-- >>> ');
  FOREACH p IN ARRAY parts LOOP
    i := i + 1;
    CONTINUE WHEN length(trim(p)) = 0;
    IF i = 101 THEN EXECUTE p; CONTINUE; END IF;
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
DROP POLICY IF EXISTS "product images public read" ON storage.objects;
CREATE POLICY "product images public read" ON storage.objects FOR SELECT USING (bucket_id = 'product-images');
DROP POLICY IF EXISTS "product images admin write" ON storage.objects;
CREATE POLICY "product images admin write" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'product-images' AND public.is_admin(auth.uid()))
  WITH CHECK (bucket_id = 'product-images' AND public.is_admin(auth.uid()));