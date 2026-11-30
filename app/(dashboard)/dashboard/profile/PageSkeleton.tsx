import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { Skeleton, SkeletonControl } from "@/components/shared/Skeleton";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import styles from "./profile.module.css";

/** The profile form while your details load. */
export function ProfileFormSkeleton() {
  return (
    <div className={styles.form} aria-hidden>
      {["Full name", "Email"].map((label) => (
        <div key={label} className={styles.field}>
          <Label>{label}</Label>
          <SkeletonControl />
        </div>
      ))}
      <Skeleton radius="md" width="8.5rem" height="2.5rem" className={styles.save} />
    </div>
  );
}

/** Profile before anything has loaded (route change, app start). */
export function ProfilePageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Profile"
        description="Update your display name and email address."
      />
      <Card className={styles.card}>
        <CardHeader>
          <CardTitle>Personal details</CardTitle>
          <CardDescription>
            Changes here update your record in the team directory.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileFormSkeleton />
        </CardContent>
      </Card>
    </div>
  );
}
