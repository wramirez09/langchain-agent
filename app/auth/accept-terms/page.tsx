import { redirect } from "next/navigation";

/**
 * The terms step is now part of /auth/sign-up. Old links (emails, bookmarks)
 * land here with `email`, `name` and `plan`; forward them so the form opens
 * prefilled on the same plan. A link without `plan` was always the paid flow.
 */
export default async function AcceptTermsPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; name?: string; plan?: string }>;
}) {
  const { email, name, plan } = await searchParams;
  const params = new URLSearchParams({
    plan: plan === "free" ? "free" : "paid",
  });
  if (email) params.set("email", email);
  if (name) params.set("name", name);
  redirect(`/auth/sign-up?${params.toString()}`);
}
