"use client";

import { useId } from "react";
import { Languages } from "lucide-react";
import { LOCALES, LOCALE_LABELS, type Locale } from "./dictionaries";
import { useI18n } from "./I18nProvider";

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  const noteId = useId();
  const navLabel = t("lang.navLabel");
  const navNote = t("lang.navNote");

  return (
    <div className="flex flex-col items-start gap-1 xl:flex-row xl:items-center">
      <label className="inline-flex min-h-11 items-center gap-1.5 text-sm text-ink-soft">
        <span className="sr-only">{navLabel}</span>
        <Languages aria-hidden="true" className="h-4 w-4 text-accent" />
        {/* A native select is the most accessible language picker there is —
            restyled, never replaced. It is as wide as the chosen language, not
            the longest option, so the Polish door row fits beside the lockup.
            The accessible name and tooltip state honestly that this switches
            navigation labels while page bodies stay in English. */}
        <select
          value={locale}
          onChange={(event) => setLocale(event.target.value as Locale)}
          className="field-sizing-content min-h-11 cursor-pointer rounded-xl border border-line-strong bg-surface px-2.5 text-base text-ink transition-colors hover:border-accent"
          aria-label={navLabel}
          aria-describedby={noteId}
          title={navNote}
        >
          {LOCALES.map((code) => (
            <option key={code} value={code}>
              {LOCALE_LABELS[code]}
            </option>
          ))}
        </select>
      </label>
      {/* Visible inside the mobile drawer; stays accessible description on desktop
          without adding width to the single-row desktop header (BRAND.md §6). */}
      <span id={noteId} className="text-xs leading-5 text-ink-soft xl:sr-only">
        {navNote}
      </span>
    </div>
  );
}
