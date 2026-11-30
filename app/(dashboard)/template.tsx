"use client";

import { useEffect, useState } from "react";
import motion from "@/components/shared/motion.module.css";

/** False until the app shell has shown its first page. */
let shownFirstPage = false;

/**
 * Re-mounts on every navigation inside the app (unlike layout.tsx), so each
 * new page's content fades and rises in briefly. The first page after a full
 * load is not animated: it replaces a skeleton of the same shape, and fading
 * it in would only make it blink. Respects prefers-reduced-motion through the
 * shared motion styles.
 */
export default function DashboardTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  const [animate] = useState(shownFirstPage);
  useEffect(() => {
    shownFirstPage = true;
  }, []);
  return <div className={animate ? motion.enter : undefined}>{children}</div>;
}
