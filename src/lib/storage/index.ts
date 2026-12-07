import "server-only";
import { env } from "../env";
import { LocalStorage } from "./local";

/**
 * Private file storage. Nothing is ever public: downloads go through
 * /api/files/[id], which checks ownership and then streams the file from a
 * private folder on the server's disk (never under /public).
 */
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

let instance: Storage | null = null;

export function storage(): Storage {
  if (instance) return instance;
  instance = new LocalStorage(env().STORAGE_LOCAL_DIR);
  return instance;
}

export function setStorageForTests(s: Storage | null) {
  instance = s;
}
