CREATE OR REPLACE FUNCTION public.analytics_events_stamp_created_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  -- Visitors' page views are always dated by the database, so nobody can
  -- back-date or post-date a visit. Server-side writes keep their own value.
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.created_at := pg_catalog.now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS analytics_events_stamp_created_at ON public.analytics_events;
CREATE TRIGGER analytics_events_stamp_created_at
  BEFORE INSERT ON public.analytics_events
  FOR EACH ROW EXECUTE FUNCTION public.analytics_events_stamp_created_at();