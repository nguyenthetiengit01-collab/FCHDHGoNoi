import { getPlayerProfilePath } from "@/lib/athleteProfile";
import React from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getPublicPlayerProfileByIdOrJersey, getPublicTeammates } from "@/lib/publicHome";
import { getPlayerPositionBadge, getPlayerHamlet, getPlayerProfileImage } from "@/lib/athleteProfile";
import { PlayerProfileClient } from "@/components/PlayerProfileClient";


export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const { player } = await getPublicPlayerProfileByIdOrJersey(id);

  if (!player) notFound();

  const posBadge = getPlayerPositionBadge(player);
  const hamlet = getPlayerHamlet(player);
  const numStr = player.jersey_number !== null ? ` #${player.jersey_number}` : "";
  const title = `Cầu thủ ${player.full_name}${numStr} • ${posBadge.label} | FC HĐH Gò Nổi`;
  const description = `${player.full_name} (${posBadge.label} • Xã ${hamlet}) - Chiến binh FC Hội Đồng Hương Gò Nổi tại TP.HCM. ${
    player.playing_style ? `Lối chơi: ${player.playing_style}. ` : ""
  }${player.bio || ""}`;

  const shareImageRaw = getPlayerProfileImage(player);
  const shareImage = shareImageRaw
    ? shareImageRaw.startsWith("http")
      ? shareImageRaw
      : `https://fchdhgonoi.vercel.app${shareImageRaw}`
    : "https://fchdhgonoi.vercel.app/images/cover-team.jpg";
  const isWideImage = Boolean(shareImageRaw && shareImageRaw !== player.avatar_url);

  return {
    title,
    description,
    alternates: { canonical: getPlayerProfilePath(player) },
    openGraph: {
      title,
      description,
      url: `https://fchdhgonoi.vercel.app${getPlayerProfilePath(player)}`,
      siteName: "FC Hội Đồng Hương Gò Nổi",
      images: [
        {
          url: shareImage,
          width: isWideImage ? 1600 : 900,
          height: isWideImage ? 900 : 1200,
          alt: player.full_name,
        },
      ],
      type: "profile",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [shareImage],
    },
  };
}

export default async function CauThuProfilePage({ params }: PageProps) {
  const { id } = await params;
  const { player, matches, attendances } = await getPublicPlayerProfileByIdOrJersey(id);

  if (!player) notFound();

  const path = getPlayerProfilePath(player);
  if (path !== "/cau-thu/" + id) redirect(path);

  const safePlayer = {
    ...player,
    phone: "",
    username: "",
    pin_code: "",
    notes: "",
  };
  const teammates = await getPublicTeammates(player.id);

  return (
    <PlayerProfileClient
      player={safePlayer}
      attendances={attendances}
      matches={matches}
      teammates={teammates}
    />
  );
}

