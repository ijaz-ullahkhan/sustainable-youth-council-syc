-- Private storage for volunteer photos. No policies: only the API's secret key can read or write.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 409600, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 409600, allowed_mime_types = array['image/jpeg'];

-- Forget the scrambled internet addresses within about a day, even when nobody visits.
create extension if not exists pg_cron;
select cron.schedule('forget-addresses', '17 * * * *', $$delete from public.rate_limits where window_start < now() - interval '1 day'$$);
