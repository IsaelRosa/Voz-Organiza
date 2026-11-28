import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeDatabaseError } from "../src/db/diagnostics.ts";

test("mostra o código da causa do PostgreSQL sem incluir mensagens ou parâmetros", () => {
  const cause = Object.assign(new Error('password authentication failed for user "postgres.test"'), { code: "28P01" });
  const error = new Error("Failed query\nparams: user@example.invalid", { cause });
  assert.equal(summarizeDatabaseError(error), "code=28P01 reason=PASSWORD_AUTHENTICATION_FAILED");
});

test("distingue erro de certificado e erro de projeto ou usuário do pooler", () => {
  const tls = Object.assign(new Error("self-signed certificate in certificate chain"), { code: "SELF_SIGNED_CERT_IN_CHAIN" });
  assert.equal(summarizeDatabaseError(new Error("Failed query", { cause: tls })), "code=SELF_SIGNED_CERT_IN_CHAIN");
  const pooler = Object.assign(new Error("Tenant or user not found: postgres.test"), { code: "XX000" });
  assert.equal(summarizeDatabaseError(pooler), "code=XX000 reason=POOLER_TENANT_OR_USER_NOT_FOUND");
});

test("reconhece timeout sem código e não publica detalhes desconhecidos", () => {
  assert.equal(summarizeDatabaseError(new Error("Connection terminated due to connection timeout")), "code=UNKNOWN reason=CONNECT_TIMEOUT");
  const details = { message: "private details", code: "postgresql://user:password@host.invalid/db" };
  assert.equal(summarizeDatabaseError(details), "code=UNKNOWN");
});
