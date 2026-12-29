import { createClient } from "@supabase/supabase-js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { DomainError } from "./errors.ts";
import { ERRORS } from "./i18n.ts";

export type VerifyToken = (token: string) => Promise<string>;

/** 이 프로젝트의 Supabase Auth가 서명한 로그인 토큰만 통과시키고 사용자 ID를 돌려준다. */
export function supabaseAuth(supabaseUrl: string): VerifyToken {
  const keys = createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
  return async (token) => {
    const { payload } = await jwtVerify(token, keys, {
      audience: "authenticated",
      algorithms: ["ES256", "RS256"],
      requiredClaims: ["sub", "exp"],
    });
    return payload.sub!;
  };
}

/** 로그인 계정을 지운다. 이미 지운 계정이면 그대로 넘어간다. */
export function loginRemover(supabaseUrl: string, secretKey: string) {
  const { auth } = createClient(supabaseUrl, secretKey, { auth: { persistSession: false } });
  return async (userId: string) => {
    const { error } = await auth.admin.deleteUser(userId);
    if (error && error.code !== "user_not_found") throw error;
  };
}

export async function authenticate(header: string | undefined, verify: VerifyToken) {
  const token = header?.match(/^Bearer (.+)$/i)?.[1];
  const denied = new DomainError(401, "UNAUTHENTICATED", ERRORS.UNAUTHENTICATED);
  if (!token) throw denied;
  try {
    return await verify(token);
  } catch {
    throw denied;
  }
}
