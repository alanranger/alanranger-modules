-- Per-person Academy-email soft opt-in (trial sign-up). Unsubscribe always wins.
-- Applied live 2027-01-01 via Supabase MCP; kept here for repo history.

CREATE TABLE IF NOT EXISTS public.academy_soft_optin (
  member_id text PRIMARY KEY,
  email text,
  academy_soft_optin boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'Academy trial sign-up',
  opted_in_at timestamptz NOT NULL DEFAULT now(),
  opted_out_at timestamptz,
  opt_out_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS academy_soft_optin_email_idx
  ON public.academy_soft_optin (lower(email));

CREATE INDEX IF NOT EXISTS academy_soft_optin_true_idx
  ON public.academy_soft_optin (member_id)
  WHERE academy_soft_optin;

COMMENT ON TABLE public.academy_soft_optin IS
  'Per-person Academy-email soft opt-in. Granted on trial sign-up. Unsubscribe, suppression, bounce or complaint sets academy_soft_optin false permanently — never re-added automatically.';

ALTER TABLE public.academy_soft_optin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.academy_soft_optin FROM anon, authenticated;
GRANT ALL ON TABLE public.academy_soft_optin TO service_role;

CREATE OR REPLACE FUNCTION public.academy_soft_optin_never_readd()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.opted_out_at IS NOT NULL OR OLD.academy_soft_optin IS FALSE THEN
    NEW.academy_soft_optin := false;
    NEW.opted_out_at := COALESCE(OLD.opted_out_at, NEW.opted_out_at, now());
    NEW.opt_out_reason := COALESCE(OLD.opt_out_reason, NEW.opt_out_reason);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS academy_soft_optin_never_readd ON public.academy_soft_optin;
CREATE TRIGGER academy_soft_optin_never_readd
  BEFORE UPDATE ON public.academy_soft_optin
  FOR EACH ROW
  EXECUTE FUNCTION public.academy_soft_optin_never_readd();
