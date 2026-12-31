/**
 * The default words of the app helpers (decision 0530), in the document's language when listed here and English
 * otherwise, like the other helpers' words (decision 0517). Authors replace any of them with an attribute.
 */

/**
 * The words of one language.
 *
 * @example
 * ```ts
 * appLabels("de").undo; // "Rückgängig"
 * ```
 */
export interface AppLabels {
  readonly undo: string;
  readonly offline: string;
  readonly online: string;
  readonly restored: string;
  /** Followed by the number of items, as in "More loaded: 10". */
  readonly loaded: string;
}

// One string per language, in the order of `AppLabels`; no word holds a `|`.
const WORDS: Readonly<Record<string, string>> = {
  en: "Undo|You are offline. Changes will be sent when the connection is back.|Back online.|Your draft was restored.|More loaded:",
  de: "Rückgängig|Sie sind offline. Änderungen werden gesendet, sobald die Verbindung zurück ist.|Wieder online.|Ihr Entwurf wurde wiederhergestellt.|Mehr geladen:",
  fr: "Annuler|Vous êtes hors ligne. Les modifications seront envoyées au retour de la connexion.|De nouveau en ligne.|Votre brouillon a été restauré.|Éléments chargés :",
  es: "Deshacer|Sin conexión. Los cambios se enviarán cuando vuelva la conexión.|Conexión recuperada.|Se restauró tu borrador.|Más cargados:",
  it: "Annulla|Sei offline. Le modifiche verranno inviate al ritorno della connessione.|Di nuovo online.|La bozza è stata ripristinata.|Altri caricati:",
  nl: "Ongedaan maken|Je bent offline. Wijzigingen worden verstuurd zodra de verbinding terug is.|Weer online.|Je concept is hersteld.|Meer geladen:",
  pt: "Desfazer|Você está offline. As alterações serão enviadas quando a conexão voltar.|De volta online.|Seu rascunho foi restaurado.|Mais carregados:",
};

/**
 * The helpers' words for `lang` (only the language part counts), English when there are none. Without an
 * argument, the document's `lang`.
 *
 * @example
 * ```ts
 * appLabels("fr-CA").online; // "De nouveau en ligne."
 * ```
 */
export function appLabels(lang?: string): AppLabels {
  const tag = lang ?? document.documentElement.lang;
  const words = WORDS[tag.toLowerCase().split("-")[0] ?? ""] ?? WORDS.en ?? "";
  const [undo = "", offline = "", online = "", restored = "", loaded = ""] = words.split("|");
  return { undo, offline, online, restored, loaded };
}
