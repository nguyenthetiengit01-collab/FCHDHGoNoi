/** Balance both rows in the editor and on the public player card. */
export function photoGridClass(count: number) {
  const base = "grid gap-2 ";
  switch (count) {
    case 1:
      return base + "grid-cols-1 max-w-sm";
    case 2:
      return base + "grid-cols-2";
    case 6:
      return base + "grid-cols-2 sm:grid-cols-3";
    case 3:
      return base + "grid-cols-3";
    case 4:
      return base + "grid-cols-2 sm:grid-cols-4";
    case 5:
      return base + "grid-cols-6 [&>li]:col-span-2 [&>li:nth-child(-n+2)]:col-span-3";
    case 7:
      return base + "grid-cols-12 [&>li]:col-span-6 sm:[&>li]:col-span-3 [&>li:nth-child(-n+3)]:col-span-4";
    default:
      return base + "grid-cols-2 sm:grid-cols-4";
  }
}
