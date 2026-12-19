-- Q1416: persist the working JPEG hash alongside measurements JSON.
alter table public.critiques
  add column if not exists working_jpeg_sha1 text;
