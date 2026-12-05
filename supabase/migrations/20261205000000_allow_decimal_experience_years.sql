-- experience_years was integer-only, rejecting values like 1.5 outright
-- (Postgres raises "invalid input syntax for type integer" on insert/update).
-- numeric(4,1) allows one decimal place (e.g. 1.5, 2.5) while still bounding
-- absurd input.
--
-- marketing.all_users depends on this column, so it must be dropped and
-- recreated around the type change (definition captured as-is beforehand via
-- pg_get_viewdef, grants captured via information_schema.role_table_grants).

drop view marketing.all_users;

alter table public.mentor_profiles
  alter column experience_years type numeric(4,1) using experience_years::numeric(4,1);

create view marketing.all_users as
 SELECT p.id,
    p.name,
    p.email,
    p.username,
    p.role,
    p.created_at AS signed_up_at,
    m.category,
    m.specialization,
    m.experience_years,
    m.price_per_hour,
    m.rating,
    m.total_sessions,
    m.location,
    m.skills,
    m.website,
    m.linkedin_url,
    m.x_url,
    m.instagram_url,
    m.youtube_url,
    b.company_name,
    b.work_email,
    b.industry,
    b.website AS brand_website
   FROM profiles p
     LEFT JOIN mentor_profiles m ON m.id = p.id
     LEFT JOIN brand_profiles b ON b.id = p.id
  WHERE p.deleted_at IS NULL;

grant select on marketing.all_users to marketing_reader;
