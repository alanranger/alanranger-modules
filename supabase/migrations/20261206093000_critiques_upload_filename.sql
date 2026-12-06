alter table public.critiques add column if not exists upload_filename text;
comment on column public.critiques.upload_filename is
  'Original browser File.name at upload (no path, max 120 chars); display-only.';
