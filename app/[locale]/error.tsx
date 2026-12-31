"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";

export default function LocaleError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useTranslations("errorPage");

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-24 text-center">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">{t("title")}</h1>
      <p className="mt-4 max-w-md text-muted text-balance">{t("description")}</p>
      <button
        type="button"
        onClick={() => retry()}
        className="mt-8 cursor-pointer rounded-full bg-gradient-accent px-6 py-3 text-sm font-semibold text-black"
      >
        {t("retry")}
      </button>
    </main>
  );
}
