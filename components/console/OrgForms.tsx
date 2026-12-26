"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { SWITCHABLE_PAGES, type PageKey } from "@/lib/pages";
import { consoleAction } from "./consoleApi";
import styles from "@/app/console/console.module.css";

/** Creates a client organisation and emails its first admin an invite. */
export function AddOrganisation() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [status, setStatus] = useState("trial");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await consoleAction("create_org", { name, adminName, adminEmail, status });
      toast({ title: r.message ?? "Organisation created." });
      setOpen(false);
      setName("");
      setAdminName("");
      setAdminEmail("");
      if (r.organisationId) router.push(`/console/organisations/${r.organisationId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)} className={styles.withIcon}>
        <Plus size={18} aria-hidden="true" />
        Add organisation
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={save} className={styles.stack}>
            <DialogHeader>
              <DialogTitle>Add organisation</DialogTitle>
              <DialogDescription>
                The admin gets an email invite to set a password. Nothing is charged.
              </DialogDescription>
            </DialogHeader>
            <label className={styles.field}>
              Organisation name
              <input className={styles.control} value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className={styles.field}>
              Admin&apos;s name
              <input
                className={styles.control}
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <label className={styles.field}>
              Admin&apos;s email
              <input
                className={styles.control}
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <label className={styles.field}>
              Starts as
              <select className={styles.control} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="trial">Trial</option>
                <option value="active">Active</option>
              </select>
            </label>
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Creating…" : "Create and invite"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Emails an invite to join one organisation, as staff or as an admin. */
export function InvitePerson({ organisationId, orgName }: { organisationId: string; orgName: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("staff");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await consoleAction("invite_person", { organisationId, name, email, role });
      toast({ title: r.message ?? "Invite sent." });
      setOpen(false);
      setName("");
      setEmail("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} className={styles.withIcon}>
        <Mail size={16} aria-hidden="true" />
        Invite a person
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={save} className={styles.stack}>
            <DialogHeader>
              <DialogTitle>Invite a person to {orgName}</DialogTitle>
              <DialogDescription>They get an email invite to set a password.</DialogDescription>
            </DialogHeader>
            <label className={styles.field}>
              Name
              <input
                className={styles.control}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <label className={styles.field}>
              Email
              <input
                className={styles.control}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <label className={styles.field}>
              Role
              <select className={styles.control} value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="staff">Staff</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Sending…" : "Send invite"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One switch per page Kayd can turn off for a client. Saves as soon as one is flipped. */
export function PageSwitches({ organisationId, hidden }: { organisationId: string; hidden: PageKey[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [off, setOff] = useState<PageKey[]>(hidden);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function flip(key: PageKey) {
    const next = off.includes(key) ? off.filter((k) => k !== key) : [...off, key];
    const before = off;
    setOff(next);
    setBusy(true);
    setError(null);
    try {
      await consoleAction("set_pages", { organisationId, hiddenPages: next });
      toast({ title: "Pages saved." });
      router.refresh();
    } catch (err) {
      setOff(before);
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ul className={styles.switches}>
        {SWITCHABLE_PAGES.map((p) => {
          const on = !off.includes(p.key);
          return (
            <li key={p.key}>
              <span className={styles.attentionText}>
                <strong>{p.label}</strong>
                <span className={styles.sub}>{p.note}</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={p.label}
                disabled={busy}
                onClick={() => flip(p.key)}
                className={styles.switch}
              >
                <span className={styles.switchState}>{on ? "On" : "Off"}</span>
                <span className={on ? styles.switchTrackOn : styles.switchTrack} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className={`${styles.error} ${styles.switchError}`}>
          {error}
        </p>
      )}
    </>
  );
}
