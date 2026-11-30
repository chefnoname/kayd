/**
 * Open questions recorded when agents were imported (agents.import_note), and
 * the "Email questions" mailto link that sends them to Kayd support.
 * Pure functions: no React, no Supabase.
 */

export interface QuestionAgent {
  name: string;
  code?: string | null;
  import_note?: string | null;
}

/** Keep URLs comfortably below what mail clients and browsers accept. */
export const MAILTO_MAX_LENGTH = 1800;

const INTRO = "Questions about agents imported into Kayd:";

/** The note with whitespace collapsed, or null when there is no open question. */
export function importNoteOf(agent: QuestionAgent): string | null {
  const note = agent.import_note?.replace(/\s+/g, " ").trim();
  return note ? note : null;
}

/** "UKGLW – Glasgow: Name is only a city. …" (no code: "Glasgow: …"). */
export function questionLine(agent: QuestionAgent): string {
  const code = agent.code?.trim();
  const who = code ? `${code} – ${agent.name}` : agent.name;
  return `${who}: ${importNoteOf(agent) ?? ""}`;
}

/** One line per agent with an open question, in the order given. */
export function questionLines(agents: QuestionAgent[]): string[] {
  return agents.filter((a) => importNoteOf(a) !== null).map(questionLine);
}

export function questionsSubject(orgName?: string | null): string {
  const org = orgName?.trim();
  return org
    ? `Kayd – agent import questions (${org})`
    : "Kayd – agent import questions";
}

/** encodeURIComponent, plus the characters it leaves alone (RFC 3986). */
export function encodeMailtoPart(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

export interface QuestionsMailto {
  href: string;
  /** Questions written into the email body. */
  included: number;
  /** Questions left out to keep the link short ("…and N more"). */
  omitted: number;
  /** Every question line, for "Copy questions". */
  lines: string[];
}

function mailtoHref(to: string, subject: string, lines: string[], omitted: number): string {
  // RFC 6068: line breaks in a mailto body are CRLF.
  const bodyLines = [INTRO, "", ...lines];
  if (omitted > 0) bodyLines.push(`…and ${omitted} more`);
  return (
    `mailto:${to}` +
    `?subject=${encodeMailtoPart(subject)}` +
    `&body=${encodeMailtoPart(bodyLines.join("\r\n"))}`
  );
}

/**
 * A mailto: link listing each agent's open question, one per line. When the
 * full list would make the link longer than `maxLength`, it keeps as many
 * questions as fit and ends with "…and N more".
 */
export function buildQuestionsMailto({
  to,
  agents,
  orgName,
  maxLength = MAILTO_MAX_LENGTH,
}: {
  to: string;
  agents: QuestionAgent[];
  orgName?: string | null;
  maxLength?: number;
}): QuestionsMailto {
  const lines = questionLines(agents);
  const subject = questionsSubject(orgName);

  let n = lines.length;
  let href = mailtoHref(to, subject, lines, 0);
  while (href.length > maxLength && n > 0) {
    n--;
    href = mailtoHref(to, subject, lines.slice(0, n), lines.length - n);
  }
  return { href, included: n, omitted: lines.length - n, lines };
}
