/**
 * Every Kayd console action goes through this one route, so each is checked
 * and logged the same way:
 *   1. The caller must be active Kayd staff (verified server-side).
 *   2. The action is written to kayd_access_log BEFORE it takes effect where
 *      it reveals data, and straight after where it changes something.
 */
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import {
  AMOUNT_GRANT_MINUTES,
  OPEN_ACCOUNT_MINUTES,
  logKaydAccess,
  requireConsoleStaff,
  sendPasswordEmail,
  siteUrl,
  type ConsoleStaff,
} from "@/lib/console/server";
import { SWITCHABLE_PAGES, cleanHiddenPages } from "@/lib/pages";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAN_FOREVER = "876000h"; // 100 years

type Body = Record<string, unknown>;

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function text(v: unknown, max = 500): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Invites someone into an organisation the same way a client admin does: a
 * staff_invites row only the server can write, used up by handle_new_user().
 * That trigger always makes a staff member, so an admin is promoted afterwards.
 */
async function invitePerson(
  staff: ConsoleStaff,
  org: { id: string },
  person: { name: string; email: string; role: "admin" | "staff" },
  origin: string
): Promise<string | null> {
  const admin = createAdminClient();
  const { data: taken } = await admin.from("staff_users").select("id").ilike("email", person.email.replace(/[\\%_]/g, "\\$&")).limit(1);
  if (taken && taken.length > 0) return `${person.email} already has a Kayd login.`;

  const { data: invite, error: rowError } = await admin
    .from("staff_invites")
    .insert({ organisation_id: org.id, email: person.email, invited_by: staff.id })
    .select("id")
    .single();
  if (rowError) return rowError.message;

  const { data: invited, error } = await admin.auth.admin.inviteUserByEmail(person.email, {
    data: { invite_id: invite.id, name: person.name },
    redirectTo: `${siteUrl() || origin}/auth/callback`,
  });
  // Still there if the invite failed or only re-sent an earlier one.
  await admin.from("staff_invites").delete().eq("id", invite.id);
  if (error) return error.message;

  if (person.role === "admin" && invited.user) {
    const { error: roleError } = await admin
      .from("staff_users")
      .update({ role: "admin" })
      .eq("id", invited.user.id)
      .eq("organisation_id", org.id);
    if (roleError) return `Invited as staff, but could not make them an admin: ${roleError.message}`;
  }
  return null;
}

function id(v: unknown): string | null {
  return typeof v === "string" && UUID.test(v) ? v : null;
}

async function loadPerson(userId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("staff_users")
    .select("id, name, email, organisation_id")
    .eq("id", userId)
    .maybeSingle();
  return data;
}

async function loadOrg(orgId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("organisations")
    .select("id, name, status")
    .eq("id", orgId)
    .maybeSingle();
  return data;
}

async function handle(staff: ConsoleStaff, body: Body, origin: string) {
  const admin = createAdminClient();
  const action = text(body.action, 40);

  switch (action) {
    // ── People ────────────────────────────────────────────────────────
    case "send_reset": {
      const userId = id(body.userId);
      const person = userId && (await loadPerson(userId));
      if (!person) return bad("Person not found.", 404);
      await sendPasswordEmail(person.email, `${siteUrl() || origin}/login`);
      await logKaydAccess(staff, {
        organisationId: person.organisation_id,
        action: "sent_reset",
        targetUserId: person.id,
        targetName: person.name,
      });
      return NextResponse.json({ ok: true, message: `Reset link sent to ${person.email}.` });
    }

    case "sign_out": {
      const userId = id(body.userId);
      const person = userId && (await loadPerson(userId));
      if (!person) return bad("Person not found.", 404);
      const { error } = await admin.rpc("kayd_revoke_sessions", { target: person.id });
      if (error) return bad(error.message, 500);
      await logKaydAccess(staff, {
        organisationId: person.organisation_id,
        action: "signed_out",
        targetUserId: person.id,
        targetName: person.name,
      });
      return NextResponse.json({ ok: true, message: `${person.name} has been signed out of every device.` });
    }

    case "lock": {
      const userId = id(body.userId);
      const reason = text(body.reason);
      if (reason.length < 5) return bad("Give a reason of at least 5 characters.");
      const person = userId && (await loadPerson(userId));
      if (!person) return bad("Person not found.", 404);
      const { error: e1 } = await admin
        .from("staff_users")
        .update({ locked_at: new Date().toISOString(), locked_reason: reason })
        .eq("id", person.id);
      if (e1) return bad(e1.message, 500);
      await admin.auth.admin.updateUserById(person.id, { ban_duration: BAN_FOREVER });
      await admin.rpc("kayd_revoke_sessions", { target: person.id });
      await logKaydAccess(staff, {
        organisationId: person.organisation_id,
        action: "locked",
        targetUserId: person.id,
        targetName: person.name,
        reason,
      });
      return NextResponse.json({ ok: true, message: `${person.name} is locked and signed out.` });
    }

    case "unlock": {
      const userId = id(body.userId);
      const person = userId && (await loadPerson(userId));
      if (!person) return bad("Person not found.", 404);
      const { error: e1 } = await admin
        .from("staff_users")
        .update({ locked_at: null, locked_reason: null })
        .eq("id", person.id);
      if (e1) return bad(e1.message, 500);
      await admin.auth.admin.updateUserById(person.id, { ban_duration: "none" });
      await logKaydAccess(staff, {
        organisationId: person.organisation_id,
        action: "unlocked",
        targetUserId: person.id,
        targetName: person.name,
      });
      return NextResponse.json({ ok: true, message: `${person.name} can sign in again.` });
    }

    // ── Organisations ────────────────────────────────────────────────
    case "suspend": {
      const orgId = id(body.organisationId);
      const reason = text(body.reason);
      if (reason.length < 5) return bad("Give a reason of at least 5 characters.");
      const org = orgId && (await loadOrg(orgId));
      if (!org) return bad("Organisation not found.", 404);
      const { error } = await admin
        .from("organisations")
        .update({
          status: "suspended",
          suspended_at: new Date().toISOString(),
          suspended_reason: reason,
          suspended_by: staff.id,
        })
        .eq("id", org.id);
      if (error) return bad(error.message, 500);
      const { data: members } = await admin
        .from("staff_users")
        .select("id")
        .eq("organisation_id", org.id);
      await Promise.all(
        (members ?? []).map((m) => admin.rpc("kayd_revoke_sessions", { target: m.id }))
      );
      await logKaydAccess(staff, { organisationId: org.id, action: "suspended", reason });
      return NextResponse.json({ ok: true, message: `${org.name} is suspended. Everyone has been signed out.` });
    }

    case "reactivate": {
      const orgId = id(body.organisationId);
      const org = orgId && (await loadOrg(orgId));
      if (!org) return bad("Organisation not found.", 404);
      const { error } = await admin
        .from("organisations")
        .update({ status: "active", suspended_at: null, suspended_reason: null, suspended_by: null })
        .eq("id", org.id);
      if (error) return bad(error.message, 500);
      await logKaydAccess(staff, { organisationId: org.id, action: "reactivated" });
      return NextResponse.json({ ok: true, message: `${org.name} is active again.` });
    }

    case "show_amounts": {
      const orgId = id(body.organisationId);
      const reason = text(body.reason);
      if (reason.length < 10) return bad("Give a reason of at least 10 characters.");
      const org = orgId && (await loadOrg(orgId));
      if (!org) return bad("Organisation not found.", 404);
      const expiresAt = new Date(Date.now() + AMOUNT_GRANT_MINUTES * 60_000).toISOString();
      await logKaydAccess(staff, {
        organisationId: org.id,
        action: "viewed_amounts",
        reason,
        expiresAt,
      });
      return NextResponse.json({ ok: true, expiresAt });
    }

    // ── Master account: open a client's account as its admin ───────
    // The log row IS the access: kayd_master_access() reads it (030).
    case "open_account": {
      if (!staff.isMaster) return bad("Only a master account can open a client's account.", 403);
      const orgId = id(body.organisationId);
      const org = orgId && (await loadOrg(orgId));
      if (!org) return bad("Organisation not found.", 404);
      const expiresAt = new Date(Date.now() + OPEN_ACCOUNT_MINUTES * 60_000).toISOString();
      await logKaydAccess(staff, { organisationId: org.id, action: "opened_account", expiresAt });
      return NextResponse.json({ ok: true, expiresAt });
    }

    case "close_account": {
      if (!staff.isMaster) return bad("Only a master account can do this.", 403);
      const { data: last } = await admin
        .from("kayd_access_log")
        .select("organisation_id, action")
        .eq("staff_id", staff.id)
        .in("action", ["opened_account", "closed_account"])
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (last?.action === "opened_account") {
        await logKaydAccess(staff, { organisationId: last.organisation_id, action: "closed_account" });
      }
      return NextResponse.json({ ok: true });
    }

    case "update_subscription": {
      const orgId = id(body.organisationId);
      const org = orgId && (await loadOrg(orgId));
      if (!org) return bad("Organisation not found.", 404);
      const day = (v: unknown) =>
        typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
      const price =
        body.priceGbpMonthly === "" || body.priceGbpMonthly === null || body.priceGbpMonthly === undefined
          ? null
          : Number(body.priceGbpMonthly);
      if (price !== null && (!Number.isFinite(price) || price < 0)) return bad("Price must be a positive number.");
      const statusIn = text(body.status, 20);
      const status = org.status === "suspended" ? "suspended" : statusIn === "trial" ? "trial" : "active";
      const { error } = await admin
        .from("organisations")
        .update({
          plan: text(body.plan, 60) || null,
          price_gbp_monthly: price,
          renews_on: day(body.renewsOn),
          trial_ends_on: day(body.trialEndsOn),
          status,
        })
        .eq("id", org.id);
      if (error) return bad(error.message, 500);
      await logKaydAccess(staff, { organisationId: org.id, action: "subscription_updated" });
      return NextResponse.json({ ok: true, message: "Subscription saved." });
    }

    // ── New organisations and people ──────────────────────────────────
    case "create_org": {
      const name = text(body.name, 120);
      const adminName = text(body.adminName, 120);
      const adminEmail = text(body.adminEmail, 200).toLowerCase();
      if (name.length < 2) return bad("Give the organisation a name.");
      if (adminName.length < 2) return bad("Give the admin's name.");
      if (!EMAIL.test(adminEmail)) return bad("That email address doesn't look right.");
      const status = text(body.status, 20) === "active" ? "active" : "trial";

      const { data: org, error } = await admin
        .from("organisations")
        .insert({ name, status })
        .select("id, name")
        .single();
      if (error) return bad(error.message, 500);

      const problem = await invitePerson(staff, org, { name: adminName, email: adminEmail, role: "admin" }, origin);
      if (problem) {
        // Nothing has used the new organisation yet, so take it back out.
        await admin.from("organisations").delete().eq("id", org.id);
        return bad(problem);
      }
      await logKaydAccess(staff, { organisationId: org.id, action: "org_created", targetName: adminEmail });
      return NextResponse.json({
        ok: true,
        organisationId: org.id,
        message: `${org.name} created. An invite went to ${adminEmail}.`,
      });
    }

    case "invite_person": {
      const orgId = id(body.organisationId);
      const org = orgId && (await loadOrg(orgId));
      if (!org) return bad("Organisation not found.", 404);
      if (org.status === "suspended") return bad("Reactivate the organisation before inviting people.");
      const name = text(body.name, 120);
      const email = text(body.email, 200).toLowerCase();
      if (name.length < 2) return bad("Give the person's name.");
      if (!EMAIL.test(email)) return bad("That email address doesn't look right.");
      const role = text(body.role, 20) === "admin" ? "admin" : "staff";

      const problem = await invitePerson(staff, org, { name, email, role }, origin);
      if (problem) return bad(problem);
      await logKaydAccess(staff, { organisationId: org.id, action: "invited_person", targetName: email });
      return NextResponse.json({ ok: true, message: `Invite sent to ${email}.` });
    }

    // ── Pages ─────────────────────────────────────────────────────────
    case "set_pages": {
      const orgId = id(body.organisationId);
      const org = orgId && (await loadOrg(orgId));
      if (!org) return bad("Organisation not found.", 404);
      const hidden = cleanHiddenPages(body.hiddenPages);
      const { error } = await admin.from("organisations").update({ hidden_pages: hidden }).eq("id", org.id);
      if (error) return bad("Pages can't be switched yet: the database update (033) has not been run.", 409);
      const off = SWITCHABLE_PAGES.filter((p) => hidden.includes(p.key)).map((p) => p.label);
      await logKaydAccess(staff, {
        organisationId: org.id,
        action: "pages_changed",
        targetName: off.length ? `Off: ${off.join(", ")}` : "All pages on",
      });
      return NextResponse.json({ ok: true, message: "Pages saved." });
    }

    default:
      return bad("Unknown action.");
  }
}

export async function POST(request: NextRequest) {
  const staff = await requireConsoleStaff(request);
  if (!staff) return bad("Forbidden", 403);

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return bad("Invalid request.");
  }

  try {
    return await handle(staff, body, request.nextUrl.origin);
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Something went wrong.", 500);
  }
}
