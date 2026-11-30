"use client";

import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { SkeletonButton } from "@/components/shared/Skeleton";
import { UserManagementTable } from "@/components/admin/UserManagementTable";
import styles from "./admin.module.css";

const noop = () => {};

/** The admin panel before the user list has loaded. */
export function AdminPageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Admin panel"
        description="Manage all users across the platform."
        actions={<SkeletonButton width="9.5rem" />}
      />
      <UserManagementTable
        loading
        users={[]}
        currentUserId=""
        canManageAdmins
        onChangeRole={noop}
        onDeactivate={noop}
        onResetPassword={noop}
      />
    </div>
  );
}
