import { LoadingStatus, SkeletonText } from "./Skeleton";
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

/**
 * The page header while a page loads: the real title (it never changes), a
 * placeholder description when it depends on data, and placeholder buttons.
 */
export function PageHeaderSkeleton({
  title,
  description,
  titleAside,
  actions,
}: {
  title: string;
  /** Real text, or a width for a placeholder line. */
  description?: React.ReactNode | { placeholder: string };
  titleAside?: React.ReactNode;
  /** Placeholder actions, e.g. <SkeletonButton />s. */
  actions?: React.ReactNode;
}) {
  const desc =
    description && typeof description === "object" && "placeholder" in description ? (
      <SkeletonText width={description.placeholder} />
    ) : (
      (description as React.ReactNode)
    );
  return (
    <>
      <LoadingStatus label={`Loading ${title}`} />
      <PageHeader
        title={title}
        titleAside={titleAside}
        description={desc}
        actions={actions}
      />
    </>
  );
}
