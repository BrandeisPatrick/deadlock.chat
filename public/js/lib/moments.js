/**
 * What the page adds to a moment of a review, by its title: what to do next time, and whether it has a time and place.
 * The titles come from findMoments() in worker/review.mjs. The advice fits every match, so it holds no number.
 */
const ADVICE = {
    'A costly death': 'With an objective at stake, play from behind your team.',
    'A lost fight': 'When two of your team are down, leave the fight.',
    'Caught alone': 'Before you walk on alone, look at the map. Who is missing?',
    'A rough patch': 'After two quick deaths, take safe souls before the next fight.',
    'A hard lane': 'Behind in lane, stay near your Guardian and take what is safe.',
    'An open map': 'After a won fight, take the nearest objective.',
    'Your souls slowed down': 'Between fights, clear a wave or a camp on your way.',
    'A late big item': 'Choose your first big item early, and save for it.'
};
const NEMESIS = / had your number$/;
/** About a stretch of the match, not about one time and place. */
const STRETCHES = ['Your longest life', 'Your souls slowed down'];

/** A moment that went well, or that only compares numbers, has no advice. */
export function adviceFor({ kind, title }) {
    if (kind === 'good') return null;
    return NEMESIS.test(title) ? `Know where ${title.replace(NEMESIS, '')} is before you step forward.` : ADVICE[title] ?? null;
}

/** Whether it happened at one time, so that the map can show who was where. */
export const isPlaced = ({ at, title }, durationS) => at < durationS && !STRETCHES.includes(title);

/** The time above the moment. */
export function timeOf({ at, title }, durationS) {
    return at >= durationS ? 'Whole match' : STRETCHES.includes(title) ? null : at;
}
