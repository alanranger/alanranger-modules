alter table public.critiques
  add column if not exists small_file boolean not null default false,
  add column if not exists crop_px integer,
  add column if not exists source_width integer,
  add column if not exists source_height integer;

comment on column public.critiques.small_file is 'True when detail crop size was under 256px (very small upload).';
comment on column public.critiques.crop_px is 'Side length of each 100% detail crop square at upload.';
comment on column public.critiques.source_width is 'Original pixel width at upload (before working resize).';
comment on column public.critiques.source_height is 'Original pixel height at upload (before working resize).';
