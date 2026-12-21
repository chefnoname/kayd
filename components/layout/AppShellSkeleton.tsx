import Image from "next/image";
import { Skeleton, SkeletonText } from "@/components/shared/Skeleton";
import { NAV_GROUPS } from "./nav";
import sidebarStyles from "./Sidebar.module.css";
import headerStyles from "./AppHeader.module.css";

/**
 * The sidebar while the app is starting: same box, logo and row heights as
 * <Sidebar>, with placeholders for the links every role sees.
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
        {NAV_GROUPS.map((group) => (
          <div key={group.id} className={sidebarStyles.group}>
            {group.title && (
              <span className={sidebarStyles.groupTitle}>{group.title}</span>
            )}
            {group.items
              .filter((item) => !item.roles)
              .map((item) => (
                <span
                  key={item.href}
                  className={`${sidebarStyles.link} ${sidebarStyles.placeholder}`}
                >
                  <Skeleton width={18} height={18} radius="sm" />
                  <span className={sidebarStyles.label}>
                    {/* Roughly the label's length, so the phone strip keeps its size */}
                    <SkeletonText width={`${item.label.length * 0.5}rem`} inline />
                  </span>
                </span>
              ))}
          </div>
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
