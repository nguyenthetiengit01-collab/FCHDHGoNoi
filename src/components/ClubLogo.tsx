"use client";

import { getImageProps } from "next/image";
import { OFFICIAL_LOGO_URL } from "@/types/app";

// Keep a plain image with a single 96px source for PNG export at 2.5x.
const logo = getImageProps({ src: OFFICIAL_LOGO_URL, width: 48, height: 48, alt: "" }).props.src;

export function ClubLogo({ alt, className }: { alt: string; className: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo} alt={alt} width={48} height={48} className={className}
      onError={event => {
        if (event.currentTarget.getAttribute("src") !== OFFICIAL_LOGO_URL) {
          event.currentTarget.src = OFFICIAL_LOGO_URL;
        }
      }} />
  );
}
