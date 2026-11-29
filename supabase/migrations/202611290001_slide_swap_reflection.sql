begin;
-- A finalized proof asset is immutable; its reflection follows that exact attempt.
alter table private.swap_assets add column reflection text
 check(reflection is null or (kind='proof' and length(btrim(reflection)) between 1 and 2000 and reflection ~ '[^[:space:]]'));

do $$ declare body text;old text;begin
 body=pg_get_functiondef('public.prepare_slide_swap(uuid,text,jsonb,uuid,timestamptz,uuid)'::regprocedure);
 old=body;
 body=replace(body,'mime=p_file->>''mime'';', $patch$
 if p_kind='proof' and (jsonb_typeof(p_file->'reflection') is distinct from 'string'
  or length(btrim(p_file->>'reflection')) not between 1 and 2000 or p_file->>'reflection' !~ '[^[:space:]]') then
  raise exception using errcode='22023',message='Tell us how presenting went (up to 2,000 characters) before submitting your meeting photo';
 end if;
 mime=p_file->>'mime';$patch$);
 if body=old then raise exception 'Missing proof validation anchor';end if;
 old=body;
 body=replace(body,'expected_id,expected_version,group_version) values(', 'expected_id,expected_version,group_version,reflection) values(');
 body=replace(body,'p_expected,p_expected_version,g.version) returning * into f;', 'p_expected,p_expected_version,g.version,case when p_kind=''proof'' then btrim(p_file->>''reflection'') else null end) returning * into f;');
 if body=old or position('then btrim(p_file' in body)=0 then raise exception 'Missing proof snapshot anchor';end if;
 execute body;

 body=pg_get_functiondef('public.read_slide_swap(uuid,boolean)'::regprocedure);old=body;
 body=replace(body,'''feedback'',s.feedback', '''reflection'',(select f.reflection from private.swap_assets f where f.id=snap.asset_id),''feedback'',s.feedback');
 if body=old then raise exception 'Missing member attempt projection anchor';end if;execute body;

 body=pg_get_functiondef('public.slide_swap_review(uuid)'::regprocedure);old=body;
 body=replace(body,'''photoId'',snap.asset_id', '''reflection'',(select f.reflection from private.swap_assets f where f.id=snap.asset_id),''photoId'',snap.asset_id');
 if body=old then raise exception 'Missing admin attempt projection anchor';end if;execute body;
end $$;
-- Existing ready proofs and already-prepared uploads remain valid with null reflection.
-- New proof requests validate and receipt the text with their existing file payload.
commit;
