import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decryptBackup } from "../backup-decrypt.ts";

// sample.tkdl-backup was made with exactly the workflow's command:
//   openssl enc -aes-256-cbc -salt -pbkdf2 -md sha256 -iter 200000 -pass env:PASSWORD  (password "correct horse battery")
const f = readFileSync(new URL("./fixtures/sample.tkdl-backup", import.meta.url));
const buf = f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);

test("opens a weekly backup made by openssl", async () => {
  const backup = JSON.parse(await decryptBackup(buf, "correct horse battery"));
  assert.equal(backup.format, "tkdl-league-backup");
  assert.equal(backup.data.players[0].name, "Graeme");
});

test("a wrong password or a different file is refused clearly", async () => {
  await assert.rejects(() => decryptBackup(buf, "nope"), /Wrong password/);
  await assert.rejects(() => decryptBackup(new TextEncoder().encode('{"a":1}').buffer, "x"), /isn't a TKDL automatic backup/);
});
