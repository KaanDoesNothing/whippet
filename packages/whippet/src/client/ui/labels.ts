/**
 * The default words of the built-in helpers (decision 0517): the toast region's name, the dismiss, confirm and
 * cancel buttons, the shortcut help and the clipboard feedback. They follow the document's `lang`, like
 * `whippet-lang/format`, for the languages below, and English otherwise; every one can be replaced per call.
 */

/**
 * The words of one language.
 *
 * @example
 * ```ts
 * const words: HelperLabels = helperLabels("de");
 * ```
 */
export interface HelperLabels {
  readonly notifications: string;
  readonly dismiss: string;
  readonly confirm: string;
  readonly cancel: string;
  readonly shortcuts: string;
  readonly close: string;
  readonly copied: string;
  readonly copyFailed: string;
  readonly linkCopied: string;
}

// One string per language, in the order of `HelperLabels`, keeps the helper scripts small; no word holds a `|`.
const WORDS: Readonly<Record<string, string>> = {
  en: "Notifications|Dismiss|OK|Cancel|Keyboard shortcuts|Close|Copied|Could not copy|Link copied",
  de: "Benachrichtigungen|Schließen|OK|Abbrechen|Tastenkürzel|Schließen|Kopiert|Kopieren fehlgeschlagen|Link kopiert",
  fr: "Notifications|Fermer|OK|Annuler|Raccourcis clavier|Fermer|Copié|Impossible de copier|Lien copié",
  es: "Notificaciones|Cerrar|Aceptar|Cancelar|Atajos de teclado|Cerrar|Copiado|No se pudo copiar|Enlace copiado",
  it: "Notifiche|Chiudi|OK|Annulla|Scorciatoie da tastiera|Chiudi|Copiato|Impossibile copiare|Link copiato",
  nl: "Meldingen|Sluiten|OK|Annuleren|Sneltoetsen|Sluiten|Gekopieerd|Kopiëren mislukt|Link gekopieerd",
  pt: "Notificações|Fechar|OK|Cancelar|Atalhos de teclado|Fechar|Copiado|Não foi possível copiar|Link copiado",
};

/**
 * The helpers' words for `lang` (a BCP 47 tag; only the language part counts), English when there are none.
 * Without an argument, the document's `lang`.
 *
 * @example
 * ```ts
 * helperLabels("de-AT").cancel; // "Abbrechen"
 * ```
 */
export function helperLabels(lang?: string): HelperLabels {
  const tag = lang ?? (typeof document === "undefined" ? "en" : document.documentElement.lang);
  const [
    notifications = "",
    dismiss = "",
    confirm = "",
    cancel = "",
    shortcuts = "",
    close = "",
    copied = "",
    copyFailed = "",
    linkCopied = "",
  ] = (WORDS[tag.toLowerCase().split("-")[0] ?? ""] ?? WORDS.en ?? "").split("|");
  return { notifications, dismiss, confirm, cancel, shortcuts, close, copied, copyFailed, linkCopied };
}
