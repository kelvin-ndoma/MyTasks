import "server-only";
import { env } from "../env";
import { LocalStorage } from "./local";
import { S3Storage } from "./s3";

/**
 * Private file storage. Nothing is ever public: downloads go through
 * /api/files/[id], which checks ownership and then either streams the file
 * (local) or redirects to a 60-second signed URL (S3 / R2).
 */
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  /** Short-lived signed URL, or null when the driver streams through the app. */
  signedUrl(key: string, filename: string, ttlSeconds?: number): Promise<string | null>;
}

let instance: Storage | null = null;

export function storage(): Storage {
  if (instance) return instance;
  const e = env();
  instance = e.STORAGE_DRIVER === "s3" ? new S3Storage(e) : new LocalStorage(e.STORAGE_LOCAL_DIR);
  return instance;
}

export function setStorageForTests(s: Storage | null) {
  instance = s;
}
