"""관리자 도구. 예: uv run python -m app.cli prompts list"""

import argparse
import asyncio
import json
import logging
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select

from app.db.models import Prompt
from app.db.session import session_factory
from app.domain.enums import PromptStatus
from app.domain.text import normalize
from app.services import prompts
from app.workers.scheduler import run_forever


def show(rows) -> None:
    for p in rows:
        seq = f"#{p.seq}" if p.seq else "-"
        alias = f" (동의어: {', '.join(p.aliases)})" if p.aliases else ""
        print(f"{p.id:>4}  {seq:>5}  {p.status:<9}  {p.difficulty:<6}  {p.text}{alias}")


async def prompts_command(args: argparse.Namespace) -> None:
    async with session_factory()() as db, db.begin():
        match args.action:
            case "generate" | "import":
                used = await prompts.used_texts(db)
                if args.action == "generate":
                    candidates = await asyncio.to_thread(prompts.ask_llm, used)
                else:
                    raw = await asyncio.to_thread(Path(args.file).read_text, "utf-8")
                    candidates = [prompts.Candidate(**c) for c in json.loads(raw)]
                week = prompts.pick_week(candidates, {normalize(t) for t in used})
                show(await prompts.add_pending(db, week))
            case "list":
                query = select(Prompt).order_by(Prompt.id)
                if args.status:
                    query = query.where(Prompt.status == args.status)
                show(await db.scalars(query))
                print(
                    f"앞으로 쓸 수 있는 제시어: {await prompts.days_left(db, datetime.now(UTC))}개"
                )
            case "approve" | "reject":
                show(await prompts.review(db, args.ids, args.action == "approve"))
            case "publish":
                show(await prompts.publish(db))


def main() -> None:
    parser = argparse.ArgumentParser(prog="took")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("scheduler", help="라운드를 여는 작업자를 실행한다")
    actions = commands.add_parser("prompts").add_subparsers(dest="action", required=True)
    actions.add_parser("generate", help="LLM으로 7개를 만들어 검수 대기에 넣는다")
    actions.add_parser("import", help="JSON 파일의 후보를 검수 대기에 넣는다").add_argument("file")
    actions.add_parser("list").add_argument("--status", choices=list(PromptStatus))
    for name in ("approve", "reject"):
        actions.add_parser(name).add_argument("ids", type=int, nargs="+")
    actions.add_parser("publish", help="승인된 제시어에 순번을 붙여 배포한다")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    if args.command == "scheduler":
        asyncio.run(run_forever(session_factory()))
    else:
        asyncio.run(prompts_command(args))


if __name__ == "__main__":
    main()
