-- =====================================================================
-- TTBurger Validade - esquema do banco (rode no SQL Editor do Supabase)
-- =====================================================================

-- Perfis dos usuários (criado automaticamente no cadastro)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default '',
  role text not null default 'funcionario' check (role in ('admin','funcionario')),
  created_at timestamptz not null default now()
);

-- Catálogo de produtos com a validade padrão
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default '',
  storage text not null default 'refrigerado' check (storage in ('refrigerado','congelado','ambiente')),
  shelf_life_hours integer not null check (shelf_life_hours > 0),
  alert_before_hours integer not null default 24 check (alert_before_hours >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Itens etiquetados (cada cadastro de validade)
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  code text not null default upper(substr(md5(random()::text), 1, 6)),
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  storage text not null default 'refrigerado' check (storage in ('refrigerado','congelado','ambiente')),
  quantity text not null default '',
  notes text not null default '',
  responsible text not null default '',
  prepared_at timestamptz not null default now(),
  expires_at timestamptz not null,
  alert_before_hours integer not null default 24,
  status text not null default 'ativo' check (status in ('ativo','usado','descartado')),
  closed_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  warned_at timestamptz,   -- notificação "vence em breve" enviada
  expired_notified_at timestamptz -- notificação "vencido" enviada
);
create index if not exists items_status_expires_idx on public.items(status, expires_at);

-- Assinaturas de notificação push (um registro por aparelho)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Cria o perfil ao cadastrar usuário. O PRIMEIRO usuário vira admin.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    case when (select count(*) from public.profiles) = 0 then 'admin' else 'funcionario' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------------------------------------------------------------------
-- Segurança (RLS)
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.items enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists "perfis: leitura" on public.profiles;
create policy "perfis: leitura" on public.profiles for select to authenticated using (true);
drop policy if exists "perfis: admin altera" on public.profiles;
create policy "perfis: admin altera" on public.profiles for update to authenticated using (public.is_admin());

drop policy if exists "produtos: leitura" on public.products;
create policy "produtos: leitura" on public.products for select to authenticated using (true);
drop policy if exists "produtos: admin escreve" on public.products;
create policy "produtos: admin escreve" on public.products for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "itens: leitura" on public.items;
create policy "itens: leitura" on public.items for select to authenticated using (true);
drop policy if exists "itens: inserir" on public.items;
create policy "itens: inserir" on public.items for insert to authenticated with check (true);
drop policy if exists "itens: atualizar" on public.items;
create policy "itens: atualizar" on public.items for update to authenticated using (true);
drop policy if exists "itens: admin apaga" on public.items;
create policy "itens: admin apaga" on public.items for delete to authenticated using (public.is_admin());

drop policy if exists "push: dono" on public.push_subscriptions;
create policy "push: dono" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Tempo real para a lista atualizar em todos os aparelhos
do $$ begin
  alter publication supabase_realtime add table public.items;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.products;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Produtos de exemplo (ajuste à vontade)
-- ---------------------------------------------------------------------
insert into public.products (name, category, storage, shelf_life_hours, alert_before_hours)
select * from (values
  ('Blend bovino 160g (cru)', 'Carnes', 'refrigerado', 48, 12),
  ('Blend bovino 160g (congelado)', 'Carnes', 'congelado', 24*30, 48),
  ('Bacon fatiado (aberto)', 'Carnes', 'refrigerado', 24*5, 24),
  ('Queijo cheddar fatiado', 'Laticínios', 'refrigerado', 24*5, 24),
  ('Maionese da casa', 'Molhos', 'refrigerado', 24*3, 12),
  ('Alface higienizada', 'Hortifruti', 'refrigerado', 24*2, 12),
  ('Tomate fatiado', 'Hortifruti', 'refrigerado', 24, 6),
  ('Cebola caramelizada', 'Preparos', 'refrigerado', 24*4, 24),
  ('Pão brioche', 'Panificação', 'ambiente', 24*3, 12)
) as v(name, category, storage, shelf_life_hours, alert_before_hours)
where not exists (select 1 from public.products);

-- ---------------------------------------------------------------------
-- Ajustes gerais (layout da etiqueta compartilhado por todos os aparelhos)
-- ---------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists "ajustes: leitura" on public.app_settings;
create policy "ajustes: leitura" on public.app_settings for select to authenticated using (true);
drop policy if exists "ajustes: admin escreve" on public.app_settings;
create policy "ajustes: admin escreve" on public.app_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- Fila de impressão: o app grava, o agente da loja imprime na MP-4200 HS
-- ---------------------------------------------------------------------
create table if not exists public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  description text not null default '',
  payload text not null,               -- bytes ESC/POS em base64
  status text not null default 'pendente' check (status in ('pendente','imprimindo','impresso','erro')),
  error text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  printed_at timestamptz
);
create index if not exists print_jobs_status_idx on public.print_jobs(status, created_at);
alter table public.print_jobs enable row level security;
drop policy if exists "impressao: leitura" on public.print_jobs;
create policy "impressao: leitura" on public.print_jobs for select to authenticated using (true);
drop policy if exists "impressao: inserir" on public.print_jobs;
create policy "impressao: inserir" on public.print_jobs for insert to authenticated with check (true);
drop policy if exists "impressao: atualizar" on public.print_jobs;
create policy "impressao: atualizar" on public.print_jobs for update to authenticated using (true);

do $$ begin
  alter publication supabase_realtime add table public.print_jobs;
exception when duplicate_object then null; end $$;

-- Limpa trabalhos de impressão com mais de 7 dias (rodar via cron, opcional)
create or replace function public.cleanup_print_jobs() returns void language sql as $$
  delete from public.print_jobs where created_at < now() - interval '7 days';
$$;

-- ---------------------------------------------------------------------
-- Chaves VAPID das notificações push (geradas pela própria função na
-- primeira execução; só o servidor lê)
-- ---------------------------------------------------------------------
create table if not exists public.vapid_keys (
  id integer primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);
alter table public.vapid_keys enable row level security;
revoke all on public.vapid_keys from anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;
