import postgres from "postgres";
import type { Content, Difficulty, Role } from "./domain/types.ts";
import type { Versions } from "./domain/versions.ts";

export type Sql = postgres.Sql;
/** 일반 연결과 트랜잭션 모두 받는다. */
// deno-lint-ignore ban-types
export type Db = postgres.ISql<{}>;

export const connect = (url: string, max = 3): Sql =>
  postgres(url, { max, prepare: false, idle_timeout: 20, connect_timeout: 10 });

export interface Group {
  id: string;
  name: string;
  owner_id: string;
  join_code: string;
  next_prompt_seq: number;
  next_open_at: Date | null;
  time_zone: string;
  created_at: Date;
}
export interface Member {
  group_id: string;
  user_id: string;
  joined_at: Date;
  left_at: Date | null;
}
export interface Round {
  id: string;
  group_id: string;
  prompt_seq: number;
  prompt_text: string;
  aliases: string[];
  versions: Versions;
  status: "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  opened_at: Date;
  closed_at: Date | null;
  guessed_correctly: boolean | null;
  guess_close: boolean;
}
export interface Turn {
  id: string;
  round_id: string;
  user_id: string;
  position: number;
  role: Role;
  status: "WAITING" | "ACTIVE" | "SUBMITTED" | "SKIPPED" | "REMOVED";
  input_kind: Content | null;
  input_turn_id: string | null;
  activated_at: Date | null;
  rest_until: Date | null;
}
export interface Submission {
  turn_id: string;
  kind: Content;
  body: string | null;
  image_key: string | null;
  content_hash: string;
  idempotency_key: string;
}
export interface Prompt {
  id: number;
  seq: number | null;
  text: string;
  difficulty: Difficulty;
  aliases: string[];
  versions: Versions;
}
