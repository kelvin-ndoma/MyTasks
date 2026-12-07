import { withOwner, json } from "@/lib/api";
import { getTask } from "@/services/tasks";

export const dynamic = "force-dynamic";

/** JSON read of a single task (owner-only). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return withOwner(req, async (owner) => {
    const { id } = await ctx.params;
    return json(await getTask(owner.id, id));
  });
}
