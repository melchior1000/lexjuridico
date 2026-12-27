-- Tabelas que o código usa e que nunca foram criadas no banco. Sem elas o LEX respondia "ok" e perdia o
-- registro: histórico de quem fez o quê, tempo de uso, arquivo morto, retomada de tarefa, sessão do WhatsApp
-- e cobrança enviada. Só cria; não toca em tabela nem dado que já existe. Pode rodar de novo.
-- Volta: drop table das seis (nascem vazias).
do $$
declare
  eid uuid;
  t text;
  chave text;
begin
  select id into eid from public.escritorios where slug='lex-atual';
  if eid is null then raise exception 'escritório inicial não encontrado'; end if;

  create table if not exists public.auditoria(
    id bigint generated always as identity primary key,
    ts bigint, data timestamptz not null default now(), perfil text, acao text not null, dados text, ip text);
  create table if not exists public.tempo_uso(
    id text primary key, perfil text not null, data date not null, hora_inicio timestamptz not null,
    hora_fim timestamptz, minutos_ativos integer not null default 0);
  create table if not exists public.arquivo_morto_indice(
    id_indice text primary key, chat_id text, nome text, caso_tipo text, status_original text,
    ultimo_contato timestamptz, resumo text, arquivado_em timestamptz not null default now(), ficha jsonb);
  create table if not exists public.memoria_checkpoints(
    task_id text primary key, estado jsonb not null default '{}'::jsonb, atualizado_em timestamptz not null default now());
  create table if not exists public.whatsapp_sessoes(
    numero text primary key, cliente_id text, perguntas_feitas integer not null default 0, inicio timestamptz,
    ultima_msg timestamptz, escalonado boolean not null default false);
  create table if not exists public.cobrancas_pix(
    id bigint generated always as identity primary key, cliente_nome text, cliente_whatsapp text, valor numeric(14,2),
    referencia text, status text, criado_em timestamptz not null default now());

  alter table public.arquivo_morto_indice add column if not exists ficha jsonb;
  if (select count(*) from information_schema.columns where table_schema='public' and table_name='tempo_uso' and column_name in ('perfil','data'))=2 then
    create index if not exists tempo_uso_perfil_data_idx on public.tempo_uso(perfil,data);
  end if;
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='auditoria' and column_name='data') then
    create index if not exists auditoria_data_idx on public.auditoria(data desc);
  end if;

  -- Mesma muralha por escritório de 20260924120000. O valor padrão existe porque, fora do modo comercial, o
  -- servidor ainda não manda o escritório nestas tabelas.
  foreach t in array array['auditoria','tempo_uso','arquivo_morto_indice','memoria_checkpoints','whatsapp_sessoes','cobrancas_pix'] loop
    execute format('alter table public.%I add column if not exists escritorio_id uuid', t);
    execute format('update public.%I set escritorio_id=%L where escritorio_id is null', t, eid);
    execute format('alter table public.%I alter column escritorio_id set default %L::uuid', t, eid);
    execute format('alter table public.%I alter column escritorio_id set not null', t);
    if not exists (select 1 from pg_constraint where conrelid=('public.'||t)::regclass and conname=t||'_escritorio_id_fkey') then
      execute format('alter table public.%I add constraint %I foreign key(escritorio_id) references public.escritorios(id) on delete restrict', t, t||'_escritorio_id_fkey');
    end if;
    execute format('create index if not exists %I on public.%I(escritorio_id)', t||'_escritorio_id_idx', t);
    chave := case t when 'arquivo_morto_indice' then 'id_indice' when 'memoria_checkpoints' then 'task_id' when 'whatsapp_sessoes' then 'numero' end;
    if chave is not null then
      execute format('create unique index if not exists %I on public.%I(escritorio_id,%I)', t||'_escritorio_chave_idx', t, chave);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on table public.%I from public', t);
    if exists (select 1 from pg_roles where rolname='anon') then execute format('revoke all on table public.%I from anon', t); end if;
    if exists (select 1 from pg_roles where rolname='authenticated') then execute format('revoke all on table public.%I from authenticated', t); end if;
    -- A auditoria só recebe: ninguém do servidor altera nem apaga (20261006120000).
    if exists (select 1 from pg_roles where rolname='service_role') then
      execute format('revoke all on table public.%I from service_role', t);
      execute format('grant select, insert'||case when t='auditoria' then '' else ', update, delete' end||' on table public.%I to service_role', t);
    end if;
    if exists (select 1 from pg_roles where rolname='lex_backend') then
      execute format('grant select, insert'||case when t='auditoria' then '' else ', update, delete' end||' on table public.%I to lex_backend', t);
      execute format('drop policy if exists lex_backend_tenant on public.%I', t);
      execute format('create policy lex_backend_tenant on public.%I for all to lex_backend using (escritorio_id = lex_security.current_escritorio_id()) with check (escritorio_id = lex_security.current_escritorio_id())', t);
    end if;
    if to_regprocedure('lex_security.prevent_tenant_reassign()') is not null then
      execute format('drop trigger if exists trg_prevent_tenant_reassign on public.%I', t);
      execute format('create trigger trg_prevent_tenant_reassign before update on public.%I for each row execute function lex_security.prevent_tenant_reassign()', t);
    end if;
  end loop;
end $$;
