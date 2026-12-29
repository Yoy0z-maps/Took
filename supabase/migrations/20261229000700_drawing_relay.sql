-- 이제 가운데 사람은 모두 앞 그림을 보고 다시 그린다. 진행 중인 릴레이에 남은 글 차례를 그림으로 바꾼다.
-- 이미 낸 글은 완성된 릴레이에서 계속 볼 수 있도록 역할 이름과 함께 그대로 둔다.
update turns t set role = 'DRAW'
from rounds r
where r.id = t.round_id and r.status = 'IN_PROGRESS'
  and t.status in ('WAITING', 'ACTIVE') and t.role in ('HINT', 'DESCRIBE');
