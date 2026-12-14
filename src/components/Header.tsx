"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useTranslation, Language } from "@/lib/translations";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function Header() {
  const { language, setLanguage, t } = useTranslation();

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="container mx-auto flex h-14 items-center justify-between px-4">
        <Link href="/" className="flex items-center space-x-2">
          <span className="font-bold text-base sm:text-lg">TCG Tracker 🎟️</span>
        </Link>

        <nav className="flex items-center space-x-2">
          <Link href="/">
            <Button variant="ghost" size="sm">
              {t("nav_events")}
            </Button>
          </Link>
          <a href="#discord-alerts">
            <Button variant="ghost" size="sm" className="text-indigo-400 hover:text-indigo-300">
              🤖 {t("nav_discord")}
            </Button>
          </a>

          <div className="ml-2">
            <Select value={language} onValueChange={(val) => setLanguage((val as Language) || "fr")}>
              <SelectTrigger className="w-[78px] h-8 text-xs font-bold border-muted-foreground/30">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="fr">🇫🇷 FR</SelectItem>
                <SelectItem value="en">🇬🇧 EN</SelectItem>
                <SelectItem value="es">🇪🇸 ES</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </nav>
      </div>
    </header>
  );
}
