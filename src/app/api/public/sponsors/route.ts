import { getPublicSponsors } from "@/lib/publicHome";

export const dynamic = "force-dynamic";

export async function GET() {
  const sponsors = (await getPublicSponsors(true)).map(
    ({ id, name, tier, logo_url, website_url, description, is_active, sort_order }) =>
      ({ id, name, tier, logo_url, website_url, description, is_active, sort_order })
  );
  return Response.json({ sponsors });
}
