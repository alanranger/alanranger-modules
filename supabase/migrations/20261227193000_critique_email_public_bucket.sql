insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'critique-email-public',
  'critique-email-public',
  true,
  2097152,
  array['image/jpeg', 'image/png']
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "critique email public read" on storage.objects;
create policy "critique email public read"
on storage.objects
for select
using (bucket_id = 'critique-email-public');
