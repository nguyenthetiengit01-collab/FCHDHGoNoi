import type { Metadata } from "next";
import { getPublicHomePageData } from "@/lib/publicHome";
import { buildPageMetadata } from "@/lib/seo";
import { TeamManagerApp } from "@/components/TeamManagerApp";

// Only the anonymous view is rendered here. Session data stays in private API responses.
export const revalidate = 60;

export const metadata: Metadata = buildPageMetadata({
  title: "FC HĐH Gò Nổi tại TP.HCM | Cổng Thông Tin & Quản Lý Đội Bóng",
  description:
    "Trang chủ chính thức của Đội bóng FC Hội Đồng Hương Gò Nổi tại TP.HCM (Xã Gò Nổi • TP. Đà Nẵng): hồ sơ cầu thủ, lịch thi đấu, hoạt động cộng đồng và minh bạch tài chính.",
  path: "/",
});

export default async function HomePage() {
  // Dữ liệu riêng được nạp qua API sau khi phiên đã được xác thực với DB.
  const initialData = await getPublicHomePageData();
  return <TeamManagerApp initialData={initialData} />;
}

