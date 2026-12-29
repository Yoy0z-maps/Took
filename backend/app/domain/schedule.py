from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

KST = ZoneInfo("Asia/Seoul")
OPENING_TIME = time(9, 0)


def next_opening(at: datetime) -> datetime:
    """at이 속한 한국 날짜의 다음 날 09:00."""
    day = at.astimezone(KST).date() + timedelta(days=1)
    return datetime.combine(day, OPENING_TIME, KST)


def common_prompt_seq(at: datetime, first_day: date) -> int:
    """at이 속한 한국 날짜의 공통 제시어 번호. first_day가 1번이고 하루에 하나씩 늘어난다."""
    return max(1, (at.astimezone(KST).date() - first_day).days + 1)
