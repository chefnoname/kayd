import { describe, test, expect } from "vitest";
import {
  buildQuestionsMailto,
  encodeMailtoPart,
  importNoteOf,
  questionLine,
  questionLines,
  questionsSubject,
  MAILTO_MAX_LENGTH,
} from "../components/agents/importQuestions";
import { agentMatchesQuery } from "../lib/agent-search";
import { SUPPORT_EMAIL } from "../lib/support";
import { agentSaveErrorMessage } from "../components/agents/agentForm";

const TO = "support@example.test";

function decodeMailto(href: string) {
  const url = new URL(href);
  return {
    to: url.pathname,
    subject: url.searchParams.get("subject"),
    body: url.searchParams.get("body"),
  };
}

describe("import questions: lines", () => {
  test("a line is '<code> – <name>: <note>'", () => {
    expect(
      questionLine({ code: "UKGLW", name: "Glasgow", import_note: "Name is only a city." })
    ).toBe("UKGLW – Glasgow: Name is only a city.");
  });

  test("an agent without a code is just '<name>: <note>'", () => {
    expect(questionLine({ code: null, name: "ADAM", import_note: "No city given." })).toBe(
      "ADAM: No city given."
    );
  });

  test("only agents with a non-blank note are listed, in the order given", () => {
    const lines = questionLines([
      { code: "A1", name: "One", import_note: "Q1?" },
      { code: "A2", name: "Two", import_note: null },
      { code: "A3", name: "Three", import_note: "   " },
      { code: "A4", name: "Four", import_note: "Q4?" },
    ]);
    expect(lines).toEqual(["A1 – One: Q1?", "A4 – Four: Q4?"]);
  });

  test("line breaks inside a note are collapsed so each question stays on one line", () => {
    expect(importNoteOf({ name: "x", import_note: " Which\ncity?  " })).toBe("Which city?");
  });
});

describe("import questions: subject", () => {
  test("includes the organisation name when known", () => {
    expect(questionsSubject("CLICKPAY's organisation")).toBe(
      "Kayd – agent import questions (CLICKPAY's organisation)"
    );
  });
  test("omits the brackets when the organisation is not known", () => {
    expect(questionsSubject(null)).toBe("Kayd – agent import questions");
    expect(questionsSubject("  ")).toBe("Kayd – agent import questions");
  });
});

describe("import questions: mailto link", () => {
  test("encodes everything, including apostrophes and brackets", () => {
    expect(encodeMailtoPart("CLICKPAY's (org)! *&")).toBe(
      "CLICKPAY%27s%20%28org%29%21%20%2A%26"
    );
  });

  test("short list: every question is in the body, CRLF between lines", () => {
    const m = buildQuestionsMailto({
      to: TO,
      orgName: "CLICKPAY's organisation",
      agents: [
        { code: "UKHABO", name: "UKHABO", import_note: "Name is the same as the code. What is the agent's name?" },
        { code: "UKLMI", name: "Clickpay", import_note: "Is this ClickPay's own branch?" },
      ],
    });
    expect(m.included).toBe(2);
    expect(m.omitted).toBe(0);
    expect(m.href.startsWith(`mailto:${TO}?subject=`)).toBe(true);
    expect(m.href).not.toMatch(/[\s'()]/);
    expect(m.href).toContain("%0D%0A");
    const d = decodeMailto(m.href);
    expect(d.to).toBe(TO);
    expect(d.subject).toBe("Kayd – agent import questions (CLICKPAY's organisation)");
    expect(d.body!.split("\r\n")).toEqual([
      "Questions about agents imported into Kayd:",
      "",
      "UKHABO – UKHABO: Name is the same as the code. What is the agent's name?",
      "UKLMI – Clickpay: Is this ClickPay's own branch?",
    ]);
  });

  test("long list: keeps as many as fit under the limit and ends with '…and N more'", () => {
    const agents = Array.from({ length: 52 }, (_, i) => ({
      code: `UK${String(i).padStart(3, "0")}`,
      name: `Agent ${i}`,
      import_note: "Name is only a city, shared with 6 other agents. Is there a proper agent name?",
    }));
    const m = buildQuestionsMailto({ to: TO, agents, orgName: "Org" });
    expect(m.href.length).toBeLessThanOrEqual(MAILTO_MAX_LENGTH);
    expect(m.included).toBeGreaterThan(0);
    expect(m.included + m.omitted).toBe(52);
    expect(m.lines).toHaveLength(52);

    const body = decodeMailto(m.href).body!.split("\r\n");
    expect(body.at(-1)).toBe(`…and ${m.omitted} more`);
    expect(body.slice(2, -1)).toEqual(m.lines.slice(0, m.included));

    // One more question would not have fitted (allowing for "…and N more"
    // losing a digit).
    const nextLine = encodeMailtoPart("\r\n" + m.lines[m.included]);
    expect(m.href.length + nextLine.length - 1).toBeGreaterThan(MAILTO_MAX_LENGTH);
  });

  test("a tiny limit still gives a valid link with every question counted as omitted", () => {
    const m = buildQuestionsMailto({
      to: TO,
      agents: [{ code: "A", name: "B", import_note: "C?" }],
      maxLength: 10,
    });
    expect(m.included).toBe(0);
    expect(m.omitted).toBe(1);
    expect(decodeMailto(m.href).body!.endsWith("…and 1 more")).toBe(true);
  });

  test("no questions: no lines", () => {
    const m = buildQuestionsMailto({ to: TO, agents: [{ name: "x" }] });
    expect(m.lines).toEqual([]);
    expect(m.included).toBe(0);
    expect(m.omitted).toBe(0);
  });

  test("support address is the one the owner asked for", () => {
    expect(SUPPORT_EMAIL).toBe("abdicodes94@gmail.com");
  });
});

describe("agent search", () => {
  const agent = { name: "LONDON", city: null, code: "UKSHAB" };

  test("matches the code, case-insensitively", () => {
    expect(agentMatchesQuery(agent, "ukshab")).toBe(true);
    expect(agentMatchesQuery(agent, "SHA")).toBe(true);
  });
  test("matches name and city", () => {
    expect(agentMatchesQuery(agent, "lond")).toBe(true);
    expect(agentMatchesQuery({ name: "ADAM", city: "Leeds" }, "leeds")).toBe(true);
  });
  test("a missing city or code never matches and never throws", () => {
    expect(agentMatchesQuery({ name: "ADAM", city: null, code: null }, "x")).toBe(false);
    expect(agentMatchesQuery({ name: "ADAM" }, "adam")).toBe(true);
  });
  test("an empty or blank query matches everything", () => {
    expect(agentMatchesQuery(agent, "")).toBe(true);
    expect(agentMatchesQuery(agent, "   ")).toBe(true);
  });
  test("surrounding spaces are ignored", () => {
    expect(agentMatchesQuery(agent, "  ukshab ")).toBe(true);
  });
});

describe("agent save errors", () => {
  test("a duplicate code reads in plain English", () => {
    expect(
      agentSaveErrorMessage({
        code: "23505",
        message: 'duplicate key value violates unique constraint "agents_org_code_key"',
      })
    ).toBe("Another agent already uses this code.");
  });
  test("other errors are passed through", () => {
    expect(agentSaveErrorMessage({ code: "42501", message: "permission denied" })).toBe(
      "permission denied"
    );
  });
});
