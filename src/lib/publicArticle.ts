import { getPlayerProfilePath } from "./athleteProfile";
import { cache } from "react";
import { getAsyncDb } from "@/lib/db";
import { CLUB_ACTIVITIES_POSTS, type ClubActivityPost } from "@/data/clubActivities";
import { toPublicGalleryArray, toPublicMediaSrc } from "@/lib/publicHome";

export async function linkPlayers(posts: ClubActivityPost[]) {
  if (!posts.some(post => post.taggedPlayerNames?.length)) return posts;
  const players = await getAsyncDb().query<{
    id: number; full_name: string; short_name: string; jersey_number: number | null;
  }>("SELECT id, full_name, short_name, jersey_number FROM players");
  const normalize = (name: string) => name.trim().normalize("NFC").toLowerCase();
  return posts.map(post => ({
    ...post,
    taggedProfiles: post.taggedPlayerNames?.map(name => {
      const matches = players.filter(p => [p.full_name, p.short_name].some(
        value => value && normalize(value) === normalize(name)
      ));
      if (matches.length !== 1) return null;
      return { path: getPlayerProfilePath(matches[0]), jersey: matches[0].jersey_number };
    }),
  }));
}

export function safeParseArr(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// Share one database read between metadata and the server-rendered page.
// Database failures must propagate instead of being cached as missing content.
export const getPublicArticle = cache(async (idParam: string) => {
  const db = getAsyncDb();
  const row = await db
    .queryOne<{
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
      paragraphs_json: string;
      quote: string | null;
      highlights_json: string;
      tagged_players_json: string;
    }>(
      `SELECT id, category, category_label, category_badge_class, title, slug, summary,
              published_date, event_year, author, featured_image, gallery_images_json,
              reading_time, paragraphs_json, quote, highlights_json, tagged_players_json
       FROM club_posts
       WHERE id = ? OR slug = ?
       ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, published_date DESC, rowid DESC LIMIT 1`,
      [idParam, idParam, idParam]
    );

  const post: ClubActivityPost | undefined = row
    ? {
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
        galleryImages: toPublicGalleryArray(row.gallery_images_json, {
          entity: "post",
          id: row.id,
        }),
        readingTime: row.reading_time || "3 phút đọc",
        paragraphs: safeParseArr(row.paragraphs_json),
        quote: row.quote || undefined,
        highlights: safeParseArr(row.highlights_json),
        taggedPlayerNames: safeParseArr(row.tagged_players_json),
      }
    : CLUB_ACTIVITIES_POSTS.find((p) => p.id === idParam || p.slug === idParam);

  return post ? (await linkPlayers([post]))[0] : undefined;
});

export async function relatedArticles(id: string) {
  const rows = await getAsyncDb().query<{
    id: string; title: string; category_label: string; featured_image: string;
  }>(
    "SELECT id, title, category_label, featured_image FROM club_posts WHERE id <> ? ORDER BY published_date DESC, rowid DESC LIMIT 3",
    [id]
  );
  return rows.map(row => ({
    id: row.id, title: row.title, categoryLabel: row.category_label,
    featuredImage: toPublicMediaSrc(row.featured_image, { entity: "post", id: row.id, field: "featured" }),
  }));
}
