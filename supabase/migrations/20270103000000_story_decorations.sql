-- 스토리와 하이라이트 위에 붙인 글자, 이모지, GIF. 그림 파일은 그대로 두고 붙인 것만 따로 적어, 나중에도 고칠 수 있다.
-- 모양은 domain/decorations.ts가 확인한다. GIF는 KLIPY의 주소만 적고 파일은 저장하지 않는다.
alter table posts
  add column decorations jsonb not null default '[]',
  add constraint posts_decorations check (
    jsonb_typeof(decorations) = 'array' and (kind = 'STORY' or decorations = '[]')
  );
