import { randomUUID } from "node:crypto";

/** A fresh owner id per test keeps tests isolated within one database. */
export function newOwner() {
  return `owner${randomUUID().replace(/-/g, "")}`;
}
