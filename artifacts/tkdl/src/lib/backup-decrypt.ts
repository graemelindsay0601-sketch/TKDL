/**
 * Opens a weekly automatic backup (.github/workflows/weekly-backup.yml) in the browser: the file is
 * openssl's "Salted__" format, AES-256-CBC with the key and IV from PBKDF2-SHA256 (200,000 rounds),
 * wrapping a gzipped JSON backup. Nothing leaves the device.
 */
export const BACKUP_ITERATIONS = 200_000;

export async function decryptBackup(file: ArrayBuffer, password: string): Promise<string> {
  const bytes = new Uint8Array(file);
  const magic = new TextDecoder().decode(bytes.slice(0, 8));
  if (magic !== "Salted__") throw new Error("That isn't a TKDL automatic backup file");
  const salt = bytes.slice(8, 16), body = bytes.slice(16);
  const subtle = globalThis.crypto.subtle;
  const base = await subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: BACKUP_ITERATIONS }, base, 48 * 8));
  const key = await subtle.importKey("raw", bits.slice(0, 32), "AES-CBC", false, ["decrypt"]);
  let gz: ArrayBuffer;
  try { gz = await subtle.decrypt({ name: "AES-CBC", iv: bits.slice(32, 48) }, key, body); }
  catch { throw new Error("Wrong password, or the file is damaged"); }
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(stream).text();
}
