import { Search } from "lucide-react";
import styles from "@/app/console/console.module.css";

/** One search box for the whole console: organisations, people and emails. */
export function ConsoleSearch({ defaultValue = "" }: { defaultValue?: string }) {
  return (
    <form method="get" action="/console/search" role="search" className={styles.search}>
      <Search size={18} aria-hidden="true" />
      <input
        type="search"
        name="q"
        defaultValue={defaultValue}
        aria-label="Search the console"
        placeholder="Search organisations, people or emails"
        className={styles.searchInput}
      />
    </form>
  );
}
