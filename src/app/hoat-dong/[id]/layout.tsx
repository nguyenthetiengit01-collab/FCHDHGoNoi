import type { Metadata } from "next";
import { getPublicArticle } from "@/lib/publicArticle";
import { notFound } from "next/navigation";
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
  const post = await getPublicArticle(id);
  if (!post) notFound();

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
