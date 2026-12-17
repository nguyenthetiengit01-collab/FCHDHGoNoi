import { notFound } from "next/navigation";
import { getPublicArticle, relatedArticles } from "@/lib/publicArticle";
import ArticleClient from "./ArticleClient";

export const dynamic = "force-dynamic";

export default async function ActivityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post = await getPublicArticle(id);
  if (!post) notFound();
  const relatedPosts = await relatedArticles(post.id);
  return <ArticleClient post={post} relatedPosts={relatedPosts} />;
}
