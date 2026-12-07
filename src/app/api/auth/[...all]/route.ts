import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { connectDb } from "@/lib/db";

export const dynamic = "force-dynamic";

async function handle(req: Request) {
  await connectDb();
  return toNextJsHandler(auth()).POST(req);
}

export async function GET(req: Request) {
  await connectDb();
  return toNextJsHandler(auth()).GET(req);
}

export const POST = handle;
