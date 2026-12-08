ALTER TABLE public.products ADD CONSTRAINT products_slug_unique UNIQUE (slug);
DO $mig$
DECLARE sql_text text; p text; nm text;
BEGIN
  SELECT r.content INTO sql_text FROM net._http_response r WHERE r.status_code = 200 AND r.content LIKE '-- >>> fix2 seed%' ORDER BY r.id DESC LIMIT 1;
  p := split_part(sql_text, '-- >>> 20261129000000', 1);
  p := substr(p, position(E'\n' in p) + 1);
  EXECUTE p;
END
$mig$;