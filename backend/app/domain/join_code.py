import secrets

ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # 헷갈리는 0/O, 1/I/L 제외
LENGTH = 6


def generate() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(LENGTH))


def canonical(code: str) -> str:
    return "".join(c for c in code.upper() if c.isalnum())
