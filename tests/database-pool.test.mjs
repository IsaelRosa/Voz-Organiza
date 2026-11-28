import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { test } from "node:test";
import { Client } from "pg";
import { databasePoolOptions } from "../src/db/pool-options.ts";

const supabaseUrl = "postgresql://postgres.test:p%40ss%25@aws-2-us-east-1.pooler.supabase.com:5432/postgres";

test("o cliente pg valida o certificado do pooler com a CA oficial do Supabase", () => {
  const client = new Client(databasePoolOptions(`${supabaseUrl}?sslmode=require&application_name=voz`));
  assert.equal(client.host, "aws-2-us-east-1.pooler.supabase.com");
  assert.equal(client.port, 5432);
  assert.equal(client.password, "p@ss%");
  assert.equal(client.connectionParameters.application_name, "voz");
  assert.equal(client.ssl.rejectUnauthorized, true);
  assert.equal(client.ssl.checkServerIdentity, undefined);
  assert.equal(
    new X509Certificate(client.ssl.ca).fingerprint256,
    "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA",
  );
});

test("o pooler padrão exige verificação mesmo quando a URL não especifica TLS", () => {
  for (const query of ["", "?sslmode=no-verify", "?uselibpqcompat=true&sslmode=require"]) {
    const client = new Client(databasePoolOptions(`${supabaseUrl}${query}`));
    assert.equal(client.ssl.rejectUnauthorized, true);
  }
});

test("preserva outros hosts e não sobrescreve certificados configurados pelo operador", () => {
  for (const connectionString of [
    "postgresql://postgres:postgres@127.0.0.1:5432/app",
    "postgresql://postgres:test@aws-2-us-east-1.pooler.supabase.com.example.invalid:5432/postgres?sslmode=verify-full",
    `${supabaseUrl}?host=example.invalid`,
    `${supabaseUrl}?sslrootcert=%2Fetc%2Fcerts%2Fcustom.pem&sslmode=verify-full`,
    `${supabaseUrl}?sslnegotiation=direct`,
  ]) {
    assert.deepEqual(databasePoolOptions(connectionString), { connectionString });
  }
});
