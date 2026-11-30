"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SUPPORT_EMAIL } from "@/lib/support";
import { buildQuestionsMailto, type QuestionAgent } from "./importQuestions";
import styles from "./AgentImportQuestions.module.css";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers / insecure contexts: fall back to a hidden textarea.
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * "Email questions (N)": opens the user's email client with every open import
 * question addressed to Kayd support. When the list is too long for a mailto
 * link, "Copy questions" puts the full list on the clipboard as well.
 * Renders nothing when no agent has an open question.
 */
export function AgentImportQuestions({
  agents,
  orgName,
}: {
  agents: QuestionAgent[];
  orgName: string | null;
}) {
  const mail = useMemo(
    () => buildQuestionsMailto({ to: SUPPORT_EMAIL, agents, orgName }),
    [agents, orgName]
  );
  const [copied, setCopied] = useState<"ok" | "failed" | null>(null);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(null), 2500);
    return () => window.clearTimeout(t);
  }, [copied]);

  const count = mail.lines.length;
  if (count === 0) return null;

  return (
    <div className={styles.wrap}>
      <Button asChild variant="outline">
        <a
          href={mail.href}
          title={
            mail.omitted > 0
              ? `The email lists ${mail.included} of ${count} questions; use Copy questions for the full list.`
              : `Email these questions to ${SUPPORT_EMAIL}`
          }
        >
          <Mail size={16} aria-hidden />
          Email questions ({count})
        </a>
      </Button>
      {mail.omitted > 0 && (
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            setCopied((await copyText(mail.lines.join("\n"))) ? "ok" : "failed");
          }}
        >
          {copied === "ok" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied === "ok" ? "Copied" : copied === "failed" ? "Copy failed" : "Copy questions"}
        </Button>
      )}
      <span className={styles.srOnly} role="status">
        {copied === "ok" ? `Copied ${count} questions` : copied === "failed" ? "Could not copy the questions" : ""}
      </span>
    </div>
  );
}
