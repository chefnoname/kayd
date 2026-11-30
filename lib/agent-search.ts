/** The fields an agent search box matches against. */
export interface SearchableAgent {
  name: string;
  city?: string | null;
  code?: string | null;
}

/**
 * Whether an agent matches what was typed in a search box: a case-insensitive
 * substring of its name, city or code. An empty query matches every agent.
 * City and code may be missing (imported agents often have no city).
 */
export function agentMatchesQuery(agent: SearchableAgent, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [agent.name, agent.city, agent.code].some(
    (field) => !!field && field.toLowerCase().includes(q)
  );
}
