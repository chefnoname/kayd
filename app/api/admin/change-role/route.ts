import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createAdminClient } from "@/lib/supabase-admin";
import { getCaller, logMasterChange } from "@/lib/caller";

export async function POST(request: NextRequest) {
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
  const { userId, newRole } = body;

  if (!userId || !newRole) {
    return NextResponse.json(
      { error: "userId and newRole are required." },
      { status: 400 }
    );
  }

  if (!["admin", "staff"].includes(newRole)) {
    return NextResponse.json(
      { error: "Invalid role." },
      { status: 400 }
    );
  }

  // Admins can only set 'staff'
  if (callerRole === "admin" && newRole === "admin") {
    return NextResponse.json(
      { error: "Admins cannot promote to admin." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  await logMasterChange(caller, { action: "changed_role", targetUserId: userId, targetName: `now ${newRole}` });

  const { error: updateError } = await admin
    .from("staff_users")
    .update({ role: newRole })
    .eq("id", userId)
    .eq("organisation_id", callerOrgId);

  if (updateError) {
    return NextResponse.json(
      { error: updateError.message },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true });
}
