import {
  CalendarDays,
  ClipboardList,
  FileText,
  FolderDown,
  LayoutDashboard,
  PiggyBank,
  Sparkles,
  UserRound,
} from "lucide-react";

/**
 * mobileLabel is de kortere variant voor de balk onderaan op mobiel. Daar
 * staan zes of zeven items naast elkaar, dus een lang woord past niet.
 */
export const portalNav = [
  { href: "/dashboard", label: "Dashboard", mobileLabel: "Start", icon: LayoutDashboard },
  { href: "/boekingen", label: "Boekingen", mobileLabel: "Boeking", icon: CalendarDays },
  { href: "/facturen", label: "Facturen", mobileLabel: "Factuur", icon: FileText },
  { href: "/resultaten", label: "Resultaten", mobileLabel: "Resultaat", icon: FolderDown },
  { href: "/skoolpartner", label: "SkoolPartner", mobileLabel: "Punten", icon: Sparkles },
  // Eurotegoed, los van de punten. Bewust niet "CJP parkeren": de pagina
  // toont ook het saldo, het gebruik en de historie.
  { href: "/skoolpartner/cjp-tegoed", label: "CJP-tegoed", mobileLabel: "CJP", icon: PiggyBank },
  { href: "/account", label: "Account", mobileLabel: "Account", icon: UserRound },
] as const;

export type PortalNavItem = (typeof portalNav)[number] | typeof inschrijvingenNav;

/**
 * Alleen voor een school die het inschrijfsysteem gebruikt. Komt na
 * Boekingen in het menu; zonder inschrijfdag staat hij er niet.
 */
export const inschrijvingenNav = {
  href: "/inschrijvingen",
  label: "Inschrijvingen",
  mobileLabel: "Inschrijf",
  icon: ClipboardList,
} as const;

export function navVoor(toonInschrijvingen: boolean): PortalNavItem[] {
  if (!toonInschrijvingen) return [...portalNav];
  const lijst: PortalNavItem[] = [...portalNav];
  const naBoekingen = lijst.findIndex((item) => item.href === "/boekingen") + 1;
  lijst.splice(naBoekingen, 0, inschrijvingenNav);
  return lijst;
}

/**
 * Welk menu-item hoort bij deze pagina. Het langste adres dat past wint, zodat
 * op /skoolpartner/cjp-tegoed alleen "CJP-tegoed" oplicht en niet ook
 * "SkoolPartner".
 */
export function actiefAdres(pathname: string, items: readonly { href: string }[]): string | null {
  let beste: string | null = null;
  for (const { href } of items) {
    const past = pathname === href || pathname.startsWith(`${href}/`);
    if (past && (beste === null || href.length > beste.length)) beste = href;
  }
  return beste;
}
