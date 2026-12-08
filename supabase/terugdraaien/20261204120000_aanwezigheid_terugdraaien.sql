-- Terugdraaien van 20261204120000_aanwezigheid.sql, alleen als het echt nodig is.
-- Verwijdert de nieuwe tabellen en functies van de digitale aanwezigheid,
-- inclusief alles wat er sindsdien digitaal is afgetekend. Raakt verder niets.
begin;
drop function if exists public.enrollment_attendance_rest(uuid, text, uuid, uuid);
drop function if exists public.enrollment_attendance_set(uuid, uuid, text, text, text, uuid, uuid);
drop table if exists public.enrollment_attendance_log;
drop table if exists public.enrollment_attendance;
drop table if exists public.enrollment_attendance_links;
commit;
