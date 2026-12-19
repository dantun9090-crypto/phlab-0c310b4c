DROP POLICY IF EXISTS "Anon can insert monitor log rows" ON public.monitor_head_get_log;
REVOKE INSERT ON public.monitor_head_get_log FROM anon, authenticated;