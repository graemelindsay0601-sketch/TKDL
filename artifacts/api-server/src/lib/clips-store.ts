/**
 * Clips storage (Graeme, 23 Dec 2026): video clips of 180s and big finishes live in Neon Object
 * Storage (S3-compatible, 5 GB free per project), never in the database or through Render. The server
 * only hands out short-lived upload and viewing links; the bytes go straight between the phone and Neon.
 *
 * Hard caps keep it free: 3 GB stored and 1.5 GB watched a month (Neon's 5 GB a month of data out is
 * shared with the database). At a cap the gallery pauses; it never spends money.
 *
 * Settings on Render: CLIPS_S3_ENDPOINT, CLIPS_S3_REGION, CLIPS_S3_ACCESS_KEY_ID,
 * CLIPS_S3_SECRET_ACCESS_KEY, CLIPS_S3_BUCKET. Without them clips are switched off.
 */
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, PutBucketCorsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const CLIP_CAPS = {
  storageBytes: 3 * 1024 ** 3,
  monthViewBytes: 1.5 * 1024 ** 3,
  maxClipBytes: 8 * 1024 ** 2,
  keepDays: 90,
};

let client: S3Client | null = null;
const env = () => ({
  endpoint: process.env.CLIPS_S3_ENDPOINT, region: process.env.CLIPS_S3_REGION || "eu-central-1",
  key: process.env.CLIPS_S3_ACCESS_KEY_ID, secret: process.env.CLIPS_S3_SECRET_ACCESS_KEY, bucket: process.env.CLIPS_S3_BUCKET,
});

export function clipsConfigured(): boolean {
  const e = env();
  return !!(e.endpoint && e.key && e.secret && e.bucket);
}

function s3(): S3Client {
  if (client) return client;
  const e = env();
  // Checksums only when required: otherwise upload links carry a checksum of an empty body and the
  // real upload from the phone would be refused.
  client = new S3Client({ endpoint: e.endpoint, region: e.region, forcePathStyle: true, credentials: { accessKeyId: e.key!, secretAccessKey: e.secret! },
    requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" });
  return client;
}
const bucket = () => env().bucket!;

/** A link the phone uploads one clip to (5 minutes). The size is signed in, so a bigger file is refused. */
export function uploadUrl(key: string, mime: string, bytes: number): Promise<string> {
  return getSignedUrl(s3(), new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: mime, ContentLength: bytes }), { expiresIn: 300 });
}

/** A link to watch one clip (15 minutes). */
export function viewUrl(key: string): Promise<string> {
  return getSignedUrl(s3(), new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn: 900 });
}

/** Size of an uploaded clip, or null if it isn't there. */
export async function storedSize(key: string): Promise<number | null> {
  try { const h = await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: key })); return Number(h.ContentLength ?? 0); }
  catch { return null; }
}

export async function removeClip(key: string): Promise<void> {
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}

/** Browsers upload and play straight from storage, so the bucket must allow the app's address. */
export async function allowBrowserAccess(origins: string[]): Promise<void> {
  await s3().send(new PutBucketCorsCommand({ Bucket: bucket(), CORSConfiguration: { CORSRules: [{
    AllowedOrigins: origins, AllowedMethods: ["GET", "PUT", "HEAD"], AllowedHeaders: ["*"], ExposeHeaders: ["ETag", "Content-Length", "Content-Range"], MaxAgeSeconds: 3600,
  }] } }));
}
