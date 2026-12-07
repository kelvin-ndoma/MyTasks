/** Count active filter values from search params (shown on the mobile "Filters" toggle). */
export function countActive(sp: Record<string, string | undefined>, keys: string[]) {
  return keys.filter((k) => sp[k] !== undefined && sp[k] !== "").length;
}
