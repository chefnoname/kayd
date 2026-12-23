import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createAdminClient } from "@/lib/supabase-admin";

export async function POST(request: NextRequest) {
  // Authenticate the caller
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll() {},
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Check caller's role + org
  const { data: staffUser } = await supabase
    .from("staff_users")
    .select("role, organisation_id")
    .eq("id", user.id)
    .maybeSingle();

  const callerRole = staffUser?.role ?? "staff";
  const callerOrgId = (staffUser?.organisation_id as string | null) ?? null;

  if (callerRole !== "superadmin" && callerRole !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!callerOrgId) {
    return NextResponse.json(
      { error: "Your account is not attached to an organisation." },
      { status: 400 }
    );
  }

  const body = await request.json();
  const { email, name, role } = body;

  if (!email || !name) {
    return NextResponse.json(
      { error: "Email and name are required." },
      { status: 400 }
    );
  }

  // Admins can only invite staff (admins cannot create other admins).
  const resolvedRole =
    callerRole === "admin" ? "staff" : role || "staff";

  if (callerRole === "admin" && role && role !== "staff") {
    return NextResponse.json(
      { error: "Admins cannot create other admins." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();

  const normalisedEmail = String(email).trim().toLowerCase();

  // Signup metadata can be written by anyone, so the organisation lives in a row
  // only the server can add. handle_new_user finds it by id and uses it up.
  const { data: invite, error: inviteRowError } = await admin
    .from("staff_invites")
    .insert({ organisation_id: callerOrgId, email: normalisedEmail, invited_by: user.id })
    .select("id")
    .single();

  if (inviteRowError) {
    return NextResponse.json(
      { error: inviteRowError.message },
      { status: 500 }
    );
  }

  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(
    normalisedEmail,
    {
      data: { invite_id: invite.id },
      redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL || ""}/auth/callback`,
    }
  );

  // Still there if the invite failed or only re-sent an earlier one.
  await admin.from("staff_invites").delete().eq("id", invite.id);

  if (inviteError) {
    return NextResponse.json(
      { error: inviteError.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true });
}
