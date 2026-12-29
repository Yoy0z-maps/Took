import { createRemoteJWKSet, jwtVerify } from "jose";
import { DomainError } from "./errors.ts";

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

export async function authenticate(header: string | undefined, verify: VerifyToken) {
  const token = header?.match(/^Bearer (.+)$/i)?.[1];
  const denied = new DomainError(401, "UNAUTHENTICATED", "로그인이 필요해요.");
  if (!token) throw denied;
  try {
    return await verify(token);
  } catch {
    throw denied;
  }
}
