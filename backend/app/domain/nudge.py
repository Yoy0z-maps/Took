from datetime import datetime, timedelta

GRACE = timedelta(hours=1)  # 차례가 시작되고 이만큼은 찌를 수 없다
COOLDOWN = timedelta(hours=1)  # 같은 사람이 같은 차례를 다시 찌르기까지


def available_at(activated_at: datetime, last_sent_at: datetime | None) -> datetime:
    first = activated_at + GRACE
    return max(first, last_sent_at + COOLDOWN) if last_sent_at else first
