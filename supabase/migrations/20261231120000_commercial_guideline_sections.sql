-- Semantic search over the whole of each commercial guideline.
--
-- `commercial_guidelines.embedding` is built from a document's first 8,000
-- characters. 83 of the 96 documents are longer, so criteria past that point
-- counted for keyword search only.
--
-- This adds one row per section (lib/guidelineSections.ts) and a second search
-- function that ranks a document by its best section. Everything else in the
-- score is the same as search_commercial_guidelines.
--
-- Purely additive. The existing function is untouched, and the app calls the
-- new one only when GUIDELINE_SECTION_SEARCH=true. A document with no section
-- rows scores exactly as it does today.
--
-- No vector index: a few hundred rows scan faster than they are worth
-- indexing, and "best section per document" needs every distance anyway.

create table if not exists public.commercial_guideline_sections (
  guideline_id text not null
    references public.commercial_guidelines (id) on delete cascade,
  position     int  not null,
  embedding    extensions.vector(1536) not null,
  updated_at   timestamptz not null default now(),
  primary key (guideline_id, position)
);

-- Server only. RLS with no policy blocks every other role; the revoke also
-- removes the table grants Supabase gives new tables by default.
alter table public.commercial_guideline_sections enable row level security;
revoke all on table public.commercial_guideline_sections
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public.commercial_guideline_sections to service_role;

create or replace function public.search_commercial_guidelines_by_section(
  q_text       text,
  q_embedding  extensions.vector(1536),
  q_cpt        text[] default '{}',
  q_icd10      text[] default '{}',
  q_domain     text   default null,
  max_results  int    default 8
)
returns table (
  id           text,
  title        text,
  domain       text,
  treatment    text,
  procedures   text[],
  cpt_codes    text[],
  icd10_codes  text[],
  excerpt      text,
  body         text,
  score        double precision,
  signals      jsonb
)
language sql
stable
security definer
set search_path to 'public', 'extensions'
as $function$
  with q as (
    select nullif((
      select string_agg(distinct t, ' | ')
      from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(q_text, ''), '[^a-zA-Z0-9]+', ' ', 'g')), '\s+')) as t
      where length(t) > 2
    ), '') as or_terms
  ),
  best_section as (
    select guideline_id, 1 - min(embedding <=> q_embedding) as sem
    from public.commercial_guideline_sections
    where q_embedding is not null
    group by guideline_id
  ),
  scored as (
    select
      g.id, g.title, g.domain, g.treatment, g.procedures, g.cpt_codes, g.icd10_codes, g.body,
      case when (select or_terms from q) is null then 0
           else ts_rank_cd(g.tsv, to_tsquery('english', (select or_terms from q)), 32) end as lex,
      case when q_embedding is null then 0
           else greatest(1 - (g.embedding <=> q_embedding), s.sem) end as sem,
      case when cardinality(q_cpt) > 0 and g.cpt_codes && q_cpt then 10.0 else 0 end as cpt_boost,
      case when cardinality(q_icd10) > 0 and g.icd10_codes && q_icd10 then 10.0 else 0 end as icd_boost,
      case when q_domain is not null and g.domain = q_domain then 2.0 else 0 end as dom_boost,
      case when exists (
        select 1 from unnest(coalesce(g.procedures, '{}') || coalesce(g.aliases, '{}')) as p
        where length(p) > 3 and lower(coalesce(q_text, '')) like '%' || lower(p) || '%'
      ) then 5.0 else 0 end as proc_boost
    from public.commercial_guidelines g
    left join best_section s on s.guideline_id = g.id
    where (q_domain is null or g.domain = q_domain) and g.embedding is not null
  )
  select
    id, title, domain, treatment, procedures, cpt_codes, icd10_codes,
    left(body, 500) as excerpt,
    body,
    (lex * 4 + sem * 6 + cpt_boost + icd_boost + dom_boost + proc_boost)::double precision as score,
    jsonb_build_object('lex', lex, 'sem', sem, 'cpt', cpt_boost, 'icd', icd_boost, 'dom', dom_boost, 'proc', proc_boost) as signals
  from scored
  where lex > 0 or sem > 0.55 or (cpt_boost + icd_boost + proc_boost) > 0
  order by score desc
  limit greatest(coalesce(max_results, 8), 1);
$function$;

-- SECURITY DEFINER and returns full bodies, so only the service role may run
-- it (see 20261228120000_restrict_commercial_guideline_search.sql).
revoke all on function public.search_commercial_guidelines_by_section(
  text, extensions.vector, text[], text[], text, int
) from public, anon, authenticated;

grant execute on function public.search_commercial_guidelines_by_section(
  text, extensions.vector, text[], text[], text, int
) to service_role;
