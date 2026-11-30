import Image from "next/image";
import { Skeleton, SkeletonText } from "@/components/shared/Skeleton";
import sidebarStyles from "./Sidebar.module.css";
import headerStyles from "./AppHeader.module.css";

// Same number of entries a staff member sees, so the strip does not reflow.
// Roughly each label's length, fixed so the phone tab strip keeps them.
const NAV_PLACEHOLDERS = ["5.5rem", "3.5rem", "7rem", "4.5rem", "6.5rem", "5rem", "5.5rem", "3.5rem"];

/**
 * The sidebar while the app is starting: same box, logo and row heights as
 * <Sidebar>, with placeholders for the links.
 */
export function SidebarSkeleton() {
  return (
    <aside className={sidebarStyles.sidebar} aria-hidden>
      <span className={sidebarStyles.logoLink}>
        <Image
          src="/kayd-logo.png"
          alt=""
          width={480}
          height={131}
          className={sidebarStyles.logo}
          priority
        />
      </span>
      <div className={sidebarStyles.nav}>
        {NAV_PLACEHOLDERS.map((w, i) => (
          <span
            key={i}
            className={`${sidebarStyles.link} ${sidebarStyles.placeholder}`}
          >
            <Skeleton width={18} height={18} radius="sm" />
            <span className={sidebarStyles.label}>
              <SkeletonText width={w} inline />
            </span>
          </span>
        ))}
      </div>
    </aside>
  );
}

/**
 * The top bar while the app is starting: the rate labels are real (they never
 * change), the figures and the account button are placeholders.
 */
export function AppHeaderSkeleton() {
  return (
    <header className={headerStyles.header} aria-hidden>
      <span className={headerStyles.logoLink}>
        <Image
          src="/kayd-logo.png"
          alt=""
          width={480}
          height={131}
          className={headerStyles.logo}
          priority
        />
      </span>
      <div className={headerStyles.rates}>
        <span className={headerStyles.ratesTitle}>Today&apos;s rates</span>
        <span className={headerStyles.rate}>
          <span className={headerStyles.rateLabel}>
            Send<span className={headerStyles.ratePair}> GBP→USD</span>
          </span>
          <span className={headerStyles.rateValue}>
            <SkeletonText tone="inverse" width="4.25rem" inline />
          </span>
        </span>
        <span className={headerStyles.rate}>
          <span className={headerStyles.rateLabel}>
            Receive<span className={headerStyles.ratePair}> USD→GBP</span>
          </span>
          <span className={headerStyles.rateValue}>
            <SkeletonText tone="inverse" width="4.25rem" inline />
          </span>
        </span>
      </div>
      <div className={headerStyles.user}>
        <span className={headerStyles.avatarBtn}>
          <Skeleton
            tone="inverse"
            radius="circle"
            width={40}
            height={40}
            className={headerStyles.avatarPlaceholder}
          />
        </span>
      </div>
    </header>
  );
}
