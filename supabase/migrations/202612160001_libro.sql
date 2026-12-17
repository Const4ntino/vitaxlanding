begin;
create schema if not exists libro_privado;
revoke all on schema libro_privado from public, anon, authenticated;
create table if not exists libro_privado.sede (
  unica boolean primary key default true check (unica),
  sede_codigo text not null check (trim(sede_codigo) <> ''),
  razon_social text not null check (trim(razon_social) <> ''),
  ruc text not null check (ruc ~ '^[0-9]{11}$'),
  direccion text not null check (trim(direccion) <> ''),
  politica_url text not null check (politica_url ~ '^https://'),
  politica_version text not null check (trim(politica_version) <> '')
);
create table if not exists libro_privado.feriados (fecha date primary key);
-- Nacionales fijos y Jueves/Viernes Santo. Revisar al cambiar el calendario legal.
do $$
declare y int; a int; b int; c int; h int; l int; m int; n int; pascua date;
begin
  for y in 2026..2099 loop
    insert into libro_privado.feriados select make_date(y,md/100,md%100)
      from unnest(array[101,501,607,629,723,728,729,806,830,1008,1101,1208,1209,1225]) md on conflict do nothing;
    a:=y%19; b:=y/100; c:=y%100;
    h:=(19*a+b-b/4-(b-(b+8)/25+1)/3+15)%30;
    l:=(32+2*(b%4)+2*(c/4)-h-c%4)%7;
    m:=(a+11*h+22*l)/451; n:=h+l-7*m+114;
    pascua:=make_date(y,n/31,n%31+1);
    insert into libro_privado.feriados values(pascua-3),(pascua-2) on conflict do nothing;
  end loop;
end $$;
create table if not exists public.reclamaciones (
 id uuid primary key default gen_random_uuid(), correlativo text unique not null,
 fecha_registro timestamptz not null, sede_codigo text not null, razon_social text not null,
 ruc text not null, direccion text not null, politica_version text not null,
 consumidor_nombre text not null check(length(trim(consumidor_nombre)) between 1 and 200),
 consumidor_domicilio text not null check(length(trim(consumidor_domicilio)) between 1 and 500),
 consumidor_tipo_doc text not null check(consumidor_tipo_doc in ('DNI','CE','PASAPORTE','RUC')),
 consumidor_num_doc text not null check(case consumidor_tipo_doc when 'DNI' then consumidor_num_doc ~ '^[0-9]{8}$' when 'RUC' then consumidor_num_doc ~ '^[0-9]{11}$' else consumidor_num_doc ~ '^[A-Za-z0-9-]{1,24}$' end),
 consumidor_telefono text check(consumidor_telefono ~ '^[+0-9() -]{5,30}$'),
 consumidor_email text not null check(length(consumidor_email)<=254 and consumidor_email ~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$'),
 es_menor_edad boolean not null, representante_nombre text check(length(representante_nombre)<=200),
 check(not es_menor_edad or coalesce(trim(representante_nombre),'') <> ''),
 tipo_bien text not null check(tipo_bien in ('PRODUCTO','SERVICIO')),
 monto_reclamado numeric(14,2) check(monto_reclamado >= 0 and monto_reclamado <> 'NaN'::numeric),
 descripcion_bien text not null check(length(trim(descripcion_bien)) between 1 and 4000),
 tipo_registro text not null check(tipo_registro in ('RECLAMO','QUEJA')),
 detalle_reclamacion text not null check(length(trim(detalle_reclamacion)) between 1 and 8000),
 pedido_consumidor text not null check(length(trim(pedido_consumidor)) between 1 and 4000),
 acepto_politica_privacidad boolean not null check(acepto_politica_privacidad),
 conformidad_hoja boolean not null check(conformidad_hoja),
 ip_origen inet, fecha_limite_sla date not null,
 observaciones_proveedor text, fecha_comunicacion_respuesta timestamptz,
 estado text not null default 'PENDIENTE' check(estado in ('PENDIENTE','RESPONDIDO','PROPUESTA_ACEPTADA')),
 check(estado='PENDIENTE' or (fecha_comunicacion_respuesta is not null and coalesce(trim(observaciones_proveedor),'')<>'')),
 r2_constancia_key text, r2_respuesta_key text, r2_constancia_sha256 text check(r2_constancia_sha256 ~ '^[a-f0-9]{64}$'),
 r2_respuesta_sha256 text check(r2_respuesta_sha256 ~ '^[a-f0-9]{64}$'),
 constancia_enviada_email boolean not null default false, respuesta_enviada_email boolean not null default false,
 check(not constancia_enviada_email or (r2_constancia_key is not null and r2_constancia_sha256 is not null))
);
create or replace function libro_privado.preparar() returns trigger language plpgsql security definer set search_path='' as $$
declare dia date; y int; numero int; habiles int:=0;
begin
 select sede_codigo,razon_social,ruc,direccion,politica_version into strict
 new.sede_codigo,new.razon_social,new.ruc,new.direccion,new.politica_version from libro_privado.sede;
 new.fecha_registro:=clock_timestamp();
 dia:=(new.fecha_registro at time zone 'America/Lima')::date; y:=extract(year from dia);
 -- Numerar sobre filas efectivas bajo bloqueo transaccional. También tolera INSERT ... ON CONFLICT DO NOTHING.
 perform pg_advisory_xact_lock(19112011,y);
 select coalesce(max(left(r.correlativo,6)::int),0)+1 into numero from public.reclamaciones r where right(r.correlativo,4)=y::text;
 if numero>999999 then raise exception 'Numeración agotada'; end if;
 new.correlativo:=lpad(numero::text,6,'0')||'-'||y;
 while habiles<15 loop
   dia:=dia+1;
   if extract(year from dia)>2099 then raise exception 'Actualizar calendario'; end if;
   if extract(isodow from dia)<6 and not exists(select from libro_privado.feriados f where f.fecha=dia) then habiles:=habiles+1; end if;
 end loop;
 new.fecha_limite_sla:=dia; return new;
end $$;
create or replace function libro_privado.proteger() returns trigger language plpgsql set search_path='' as $$
declare editables text[]:=array['observaciones_proveedor','fecha_comunicacion_respuesta','estado','r2_constancia_key','r2_respuesta_key','r2_constancia_sha256','r2_respuesta_sha256','constancia_enviada_email','respuesta_enviada_email'];
begin
 if tg_op='DELETE' then raise exception 'Eliminación prohibida'; end if;
 if to_jsonb(old)-editables <> to_jsonb(new)-editables then raise exception 'Hoja inmutable'; end if;
 return new;
end $$;
create or replace trigger preparar before insert on public.reclamaciones for each row execute function libro_privado.preparar();
create or replace trigger proteger before update or delete on public.reclamaciones for each row execute function libro_privado.proteger();
alter table public.reclamaciones enable row level security;
revoke all on public.reclamaciones from public,anon,authenticated,service_role;
grant insert(consumidor_nombre,consumidor_domicilio,consumidor_tipo_doc,consumidor_num_doc,consumidor_telefono,consumidor_email,es_menor_edad,representante_nombre,tipo_bien,monto_reclamado,descripcion_bien,tipo_registro,detalle_reclamacion,pedido_consumidor,acepto_politica_privacidad,conformidad_hoja) on public.reclamaciones to anon,authenticated;
grant select,update on public.reclamaciones to authenticated,service_role;
grant insert on public.reclamaciones to service_role;
drop policy if exists presentar on public.reclamaciones;
create policy presentar on public.reclamaciones for insert to anon,authenticated with check(true);
drop policy if exists leer on public.reclamaciones;
create policy leer on public.reclamaciones for select to authenticated using ((auth.jwt()->'app_metadata'->>'role')='admin');
drop policy if exists gestionar on public.reclamaciones;
create policy gestionar on public.reclamaciones for update to authenticated using ((auth.jwt()->'app_metadata'->>'role')='admin') with check ((auth.jwt()->'app_metadata'->>'role')='admin');
create or replace function public.libro_sede() returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(s)-'unica' from libro_privado.sede s
$$;
revoke all on function public.libro_sede() from public,anon,authenticated;
grant execute on function public.libro_sede() to service_role;
create table if not exists libro_privado.entregas (
 id uuid primary key references public.reclamaciones(id), token uuid not null, hasta timestamptz not null
);
create or replace function public.libro_reservar(hoja uuid, turno uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 insert into libro_privado.entregas values(hoja,turno,now()+interval '5 minutes')
 on conflict(id) do update set token=excluded.token,hasta=excluded.hasta
 where libro_privado.entregas.hasta<now();
 return found;
end $$;
revoke all on function public.libro_reservar(uuid,uuid) from public,anon,authenticated;
grant execute on function public.libro_reservar(uuid,uuid) to service_role;
create index if not exists reclamaciones_numeracion on public.reclamaciones
 ((right(correlativo,4)), ((left(correlativo,6))::integer) desc);
create index if not exists reclamaciones_pendientes on public.reclamaciones(fecha_registro)
 where not constancia_enviada_email;
create or replace function public.libro_pendientes() returns setof public.reclamaciones
language sql security definer set search_path='' as $$
 select r.* from public.reclamaciones r left join libro_privado.entregas e on e.id=r.id
 where not r.constancia_enviada_email and (e.hasta is null or e.hasta<now())
 order by e.hasta nulls first,r.fecha_registro limit 2
$$;
revoke all on function public.libro_pendientes() from public,anon,authenticated;
grant execute on function public.libro_pendientes() to service_role;
commit;
