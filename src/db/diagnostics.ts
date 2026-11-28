const nodeErrorCodes = new Set([
  "EAI_AGAIN", "ENOTFOUND", "ETIMEDOUT", "ECONNREFUSED", "ECONNRESET",
  "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "ERR_INVALID_URL", "ERR_TLS_CERT_ALTNAME_INVALID",
  "CERT_HAS_EXPIRED", "CERT_NOT_YET_VALID", "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_GET_ISSUER_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);

const knownReasons = [
  [/tenant or user not found/i, "POOLER_TENANT_OR_USER_NOT_FOUND"],
  [/unable to establish connection to upstream database/i, "POOLER_UPSTREAM_UNAVAILABLE"],
  [/password authentication failed/i, "PASSWORD_AUTHENTICATION_FAILED"],
  [/client password must be a (?:non-empty )?string/i, "INVALID_CLIENT_PASSWORD"],
  [/connection terminated due to connection timeout/i, "CONNECT_TIMEOUT"],
  [/server does not support ssl connections/i, "SSL_NOT_SUPPORTED"],
] as const;

export function summarizeDatabaseError(error: unknown): string {
  let cause = error;
  let code = "UNKNOWN";
  let reason: string | undefined;

  // Drizzle wraps PostgreSQL errors and includes query parameters in its message.
  // Inspect the cause chain, but never log raw messages or parameters.
  for (let depth = 0; depth < 8 && cause !== null && typeof cause === "object"; depth++) {
    const current = cause as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof current.code === "string" && (
      (current.code.length === 5 && /^[0-9A-Z]{5}$/.test(current.code)) || nodeErrorCodes.has(current.code)
    )) {
      code = current.code;
    }
    if (typeof current.message === "string") {
      const message = current.message;
      reason = knownReasons.find(([pattern]) => pattern.test(message))?.[1] ?? reason;
    }
    cause = current.cause;
  }

  return `code=${code}${reason ? ` reason=${reason}` : ""}`;
}
