-- Ask Stavoz's daily allowance (worker/assistant.ts)
do $$ begin
  assert public.assistant_take('business:t', 2) = 1, 'first question';
  assert public.assistant_take('business:t', 2) = 2, 'second question';
  assert public.assistant_take('business:t', 2) is null, 'limit reached';
  assert public.assistant_take('business:other', 2) = 1, 'each key has its own count';
  assert public.assistant_take('x', 0) is null, 'no allowance';
  insert into public.assistant_usage (key, day, count) values ('old', current_date - 30, 5);
  assert public.assistant_take('all', 10) = 1, 'the day''s first question for everyone';
  assert not exists (select 1 from public.assistant_usage where key = 'old'), 'old rows tidied away';
end $$;

-- People using the app can't see or call it
set role authenticated;
do $$ begin
  begin
    perform public.assistant_take('business:t', 100);
    raise exception 'authenticated could call assistant_take';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.assistant_usage;
    raise exception 'authenticated could read assistant_usage';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'ALL ASSISTANT CHECKS PASSED' as result;
