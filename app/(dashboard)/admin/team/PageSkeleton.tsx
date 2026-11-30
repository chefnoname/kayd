"use client";

import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { SkeletonButton } from "@/components/shared/Skeleton";
import { UserManagementTable } from "@/components/admin/UserManagementTable";
import styles from "./team.module.css";

const noop = () => {};

/** My team before the staff list has loaded. */
export function TeamPageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="My team"
        description="Manage staff members you've invited."
        actions={<SkeletonButton width="7.5rem" />}
      />
      <UserManagementTable
        loading
        users={[]}
        currentUserId=""
        canManageAdmins={false}
        onChangeRole={noop}
        onDeactivate={noop}
        onResetPassword={noop}
      />
    </div>
  );
}
