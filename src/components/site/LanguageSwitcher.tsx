import { useTranslation } from "react-i18next";
import { Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { applyDirection } from "@/i18n";

export function LanguageSwitcher() {
  const { i18n, t } = useTranslation();
  const current = i18n.resolvedLanguage || i18n.language || "en";

  const change = (lng: "bn" | "en" | "ar") => {
    i18n.changeLanguage(lng);
    applyDirection(lng);
    try {
      localStorage.setItem("lang", lng);
    } catch {
      /* ignore */
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("common.language")}
          className="relative h-9 w-9 shrink-0 overflow-hidden"
        >
          <Languages className="h-5 w-5" />
          <span className="absolute bottom-0 end-0 rounded-full bg-primary px-1 text-[8px] font-bold text-primary-foreground uppercase leading-[10px]">
            {current.startsWith("ar") ? "ع" : current.startsWith("bn") ? "বাং" : "EN"}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onClick={() => change("bn")}
          className={current.startsWith("bn") ? "font-bold text-primary" : ""}
        >
          🇧🇩 বাংলা
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => change("en")}
          className={current.startsWith("en") ? "font-bold text-primary" : ""}
        >
          🇬🇧 English
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => change("ar")}
          className={current.startsWith("ar") ? "font-bold text-primary" : ""}
        >
          🇸🇦 العربية
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
