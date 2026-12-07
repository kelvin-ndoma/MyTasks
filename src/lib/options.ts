import "server-only";
import { listClients, listProjects } from "@/services/clients";

/** Client and project choices for forms (active only) plus a name lookup. */
export async function formOptions(ownerId: string) {
  const [clients, projects, allClients] = await Promise.all([
    listClients(ownerId),
    listProjects(ownerId),
    listClients(ownerId, { includeArchived: true }),
  ]);
  return {
    clients: clients.map((c) => ({ id: String(c._id), name: c.name, currency: c.currency ?? "KES", terms: c.paymentTermsDays ?? 14 })),
    projects: projects.map((p) => ({ id: String(p._id), name: p.name, clientId: String(p.clientId) })),
    clientName: new Map(allClients.map((c) => [String(c._id), c.name])),
  };
}
