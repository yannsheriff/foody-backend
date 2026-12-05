// Wrap annuel — récap de l'année façon « stories » (12/2026).
// Tout est en jours calendaires UTC, comme le reste du backend.

export const WRAP_YEAR = 2026;

/** Fenêtre des données (début inclus, fin exclue) : 1ᵉʳ janvier → veille de la sortie. */
export const WRAP_WINDOW_START = new Date(Date.UTC(2026, 0, 1));
export const WRAP_WINDOW_END = new Date(Date.UTC(2026, 11, 15));

/** Sortie le 15 décembre ; visible jusqu'au 31 janvier inclus. */
export const WRAP_RELEASE = new Date(Date.UTC(2026, 11, 15));
export const WRAP_VISIBLE_UNTIL = new Date(Date.UTC(2027, 1, 1));

/** Seuil d'éligibilité : jours « 3 repas remplis » dans la fenêtre. TUNABLE. */
export const WRAP_MIN_DAYS = 30;

/**
 * Badge souvenir — persisté dans `user_badges` quand l'utilisateur va au bout
 * des stories. `id` persisté : ne jamais renommer. N'apparaît dans la
 * collection qu'une fois obtenu (pas de tuile « à débloquer » éternelle).
 */
export const WRAP_BADGE = {
  id: `wrap-${WRAP_YEAR}`,
  title: `Wrap ${WRAP_YEAR}`,
  emoji: '🎁',
  description: `Tu as regardé ton année ${WRAP_YEAR} en face. Jusqu'au bout.`,
} as const;

/** Badges « souvenir » : stockés uniquement, non dérivables de l'historique. */
export const SOUVENIR_BADGES = [WRAP_BADGE] as const;
