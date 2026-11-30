/** Plain-English message for an error from saving an agent. */
export function agentSaveErrorMessage(error: { code?: string; message: string }): string {
  // Unique index from migration 024: one agent per code per organisation.
  if (error.code === "23505" && error.message.includes("agents_org_code_key")) {
    return "Another agent already uses this code.";
  }
  return error.message;
}
