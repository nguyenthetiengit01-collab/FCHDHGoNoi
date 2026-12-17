import type { Metadata } from "next";
import { CLUB_ACTIVITIES_POSTS } from "@/data/clubActivities";
import { getAsyncDb } from "@/lib/db";
import { toPublicMediaSrc } from "@/lib/publicHome";
import { buildPageMetadata, DEFAULT_OG_IMAGE } from "@/lib/seo";

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const row = await Promise.resolve().then(() => getAsyncDb().queryOne<{
    id: string; title: string; summary: string; featured_image: string;
  }>(
    `SELECT id, title, summary, featured_image FROM club_posts
     WHERE id = ? OR slug = ?
     ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, published_date DESC, rowid DESC LIMIT 1`,
    [id, id, id]
  )).catch(() => null);
  const post = row
    ? { ...row, featuredImage: toPublicMediaSrc(row.featured_image, { entity: "post", id: row.id, field: "featured" }) }
    : CLUB_ACTIVITIES_POSTS.find(p => p.id === id || p.slug === id);
  if (!post) {
    return buildPageMetadata({
      title: "Chi Tiết Hoạt Động CLB | FC HĐH Gò Nổi tại TP.HCM",
      description:
        "Thông tin hoạt động, giải đấu và sự kiện cộng đồng của FC HĐH Gò Nổi tại TP.HCM.",
      path: `/hoat-dong/${encodeURIComponent(id)}`,
      type: "article",
    });
  }

  return buildPageMetadata({
    title: `${post.title} | FC HĐH Gò Nổi tại TP.HCM`,
    description:
      post.summary?.trim() ||
      `Bài viết hoạt động ${post.title} của FC HĐH Gò Nổi tại TP.HCM.`,
    path: `/hoat-dong/${encodeURIComponent(post.id || id)}`,
    image: post.featuredImage || DEFAULT_OG_IMAGE,
    type: "article",
  });
}

export default function HoatDongDetailLayout({ children }: LayoutProps) {
  return children;
}
