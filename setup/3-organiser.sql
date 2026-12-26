-- STEP 3. Put the organiser's email between the quotes, then paste into SQL Editor and press Run.
-- One row in the result means it worked. No rows means the email does not match a user.
insert into admins (user_id, name)
select id, 'Organiser' from auth.users where lower(email) = lower(trim('PUT-EMAIL-HERE'))
on conflict (user_id) do update set name = excluded.name
returning name;
