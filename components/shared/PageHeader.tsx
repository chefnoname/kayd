import styles from "./PageHeader.module.css";

export function PageHeader({
  title,
  description,
  actions,
  titleAside,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Shown right next to the title, e.g. the pound/dollar display switch. */
  titleAside?: React.ReactNode;
}) {
  return (
    <header className={styles.wrap}>
      <div>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{title}</h1>
          {titleAside}
        </div>
        {description && <div className={styles.desc}>{description}</div>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
