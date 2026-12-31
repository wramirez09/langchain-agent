import { NextResponse } from "next/server";
import { z } from "zod";

import { requireOrg } from "@/lib/api/requireOrg";
import { canManage } from "@/lib/api/sessionOrg";
import { getOrg, updateOrgName } from "@/lib/db/repositories/org.repo";
import { describeEntitlement, getEntitlement } from "@/lib/billing/entitlement";

export const dynamic = "force-dynamic";

/**
 * GET /api/org — the caller's org profile, role, and plan.
 *
 * `apiAccess` is kept for older clients and is now always true: every plan,
 * free included, may use the API. `entitlement` carries the plan and, for the
 * free plan, the shared query balance and the end of the free period.
 */
export async function GET() {
  const s = await requireOrg();
  if (s instanceof Response) return s;

  const [org, { plan }] = await Promise.all([getOrg(s.orgId), getEntitlement(s.userId)]);
  const entitlement = await describeEntitlement(s.userId, plan);
  return NextResponse.json({ org, role: s.role, userId: s.userId, apiAccess: true, entitlement });
}

const PatchSchema = z.object({ name: z.string().trim().min(1).max(120) });

/** PATCH /api/org — rename the org (owner/admin only). */
export async function PATCH(req: Request) {
  const s = await requireOrg();
  if (s instanceof Response) return s;
  if (!canManage(s.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = PatchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { error } = await updateOrgName(s.orgId, parsed.data.name);
  if (error) return NextResponse.json({ error: "Failed to update org" }, { status: 500 });
  return NextResponse.json({ success: true });
}
