import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createAdminClient } from "@/lib/supabase-admin";
import { getCaller, logMasterChange } from "@/lib/caller";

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

  const caller = await getCaller(supabase);

  if (!caller) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const callerRole = caller.role;
  const callerOrgId = caller.organisationId;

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
  const { email, name, role, invited_by } = body;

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

  await logMasterChange(caller, { action: "invited_person", targetName: normalisedEmail });

  // The trigger handle_new_user creates the staff_users row automatically
  // when the invited user clicks their link. We only send the invite.
  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(
    normalisedEmail,
    {
      data: {
        role: "staff",
        organisation_id: callerOrgId,
        invited_by: invited_by || caller.userId,
      },
      redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL || ""}/auth/callback`,
    }
  );

  if (inviteError) {
    return NextResponse.json(
      { error: inviteError.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true });
}
