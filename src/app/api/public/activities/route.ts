import { linkPlayers, getPublicArticle, safeParseArr } from "@/lib/publicArticle";
import { NextRequest, NextResponse } from "next/server";
import { getAsyncDb } from "@/lib/db";
import { CLUB_ACTIVITIES_POSTS, type ClubActivityPost } from "@/data/clubActivities";
import { toPublicGalleryArray, toPublicMediaSrc } from "@/lib/publicHome";

export const dynamic = "force-dynamic";

function parseActivitiesLimit(raw: string | null): { ok: true; value: number } | { ok: false } {
  if (raw === null || raw.trim() === "") {
    return { ok: true, value: 50 };
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { ok: false };
  }
  return { ok: true, value: Math.min(100, parsed) };
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const idParam = (sp.get("id") || "").trim();
    const limitParsed = parseActivitiesLimit(sp.get("limit"));
    if (!limitParsed.ok) {
      return NextResponse.json({ error: "Tham số limit không hợp lệ" }, { status: 400 });
    }
    const limit = limitParsed.value;
    const archive = sp.get("archive") === "1";
    const offset = archive ? Number(sp.get("offset") ?? 0) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) {
      return NextResponse.json({ error: "Vị trí không hợp lệ" }, { status: 400 });
    }

    if (idParam) {
      const post = await getPublicArticle(idParam);
      if (!post) {
        return NextResponse.json({ error: "Không tìm thấy bài viết" }, { status: 404 });
      }

      return NextResponse.json(
        { post },
        { status: 200, headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } }
      );
    }

    const rows = await getAsyncDb()
      .query<{
        id: string;
        category: string;
        category_label: string;
        category_badge_class: string;
        title: string;
        slug: string;
        summary: string;
        published_date: string;
        event_year: string;
        author: string;
        featured_image: string;
        gallery_images_json: string;
        reading_time: string;
        tagged_players_json: string;
      }>(
        `SELECT id, category, category_label, category_badge_class, title, slug, summary,
                published_date, event_year, author, featured_image,
                ${archive ? "gallery_images_json," : ""} reading_time, tagged_players_json
         FROM club_posts
         ORDER BY published_date DESC, rowid DESC
         LIMIT ? OFFSET ?`,
        [archive ? limit + 1 : limit, offset]
      )
      .catch(() => null);

    if (archive && !rows) return NextResponse.json({ error: "Không thể tải kho ảnh" }, { status: 503 });

    const posts: ClubActivityPost[] =
      rows && rows.length > 0
        ? rows.slice(0, limit).map((row) => ({
            id: row.id,
            category: row.category as ClubActivityPost["category"],
            categoryLabel: row.category_label,
            categoryBadgeClass: row.category_badge_class,
            title: row.title,
            slug: row.slug,
            summary: row.summary,
            publishedDate: row.published_date,
            eventYear: row.event_year || undefined,
            author: row.author,
            featuredImage: toPublicMediaSrc(row.featured_image, {
              entity: "post",
              id: row.id,
              field: "featured",
            }),
            galleryImages: archive ? toPublicGalleryArray(row.gallery_images_json, { entity: "post", id: row.id }) : [],
            readingTime: row.reading_time || "3 phút đọc",
            paragraphs: [],
            highlights: [],
            taggedPlayerNames: safeParseArr(row.tagged_players_json),
          }))
        : CLUB_ACTIVITIES_POSTS.slice(0, offset ? 0 : limit).map((p) => ({
            ...p,
            galleryImages: archive ? p.galleryImages : [],
            paragraphs: [],
            highlights: [],
          }));

    return NextResponse.json(
      { posts: archive ? await linkPlayers(posts) : posts, ...(archive ? { more: (rows?.length ?? 0) > limit } : {}) },
      { status: 200, headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } }
    );
  } catch {
    return NextResponse.json({ error: "Không thể tải danh sách hoạt động" }, { status: 500 });
  }
}
