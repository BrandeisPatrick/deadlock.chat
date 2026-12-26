/**
 * #/matchups                   choose a hero
 * #/matchups/:hero             that hero's opponents and partners
 * #/matchups/:hero/:enemy      head to head
 */
import { loadStyles } from '../core/ui.js';
import { ensureHeroes, hero } from '../core/assets.js';
import { mountPicker } from '../matchups/picker.js';
import { mountHeroPage } from '../matchups/hero-page.js';
import { mountVersus } from '../matchups/versus.js';

const idsIn = (params) => params.slice(0, 2).map(Number);
const known = (id) => Number.isSafeInteger(id) && id > 0 && !hero(id).unknown;

export function title({ params }) {
    const [heroId, enemyId] = idsIn(params);
    if (!known(heroId)) return 'Matchups';
    return known(enemyId) && enemyId !== heroId ? `${hero(heroId).name} vs ${hero(enemyId).name}` : `${hero(heroId).name} matchups`;
}

export async function mount(root, { params, query, signal }) {
    const ids = idsIn(params);
    // A hero released after the app's snapshot is looked up before the link is called unknown.
    await Promise.all([loadStyles('matchups'), ensureHeroes(ids.filter((id) => Number.isSafeInteger(id) && id > 0))]);
    if (signal.aborted) return undefined;
    const [heroId, enemyId] = ids;
    if (!known(heroId)) return mountPicker(root, { signal, unknown: params.length > 0 });
    if (!known(enemyId) || enemyId === heroId) return mountHeroPage(root, { heroId, query, signal });
    return mountVersus(root, { heroId, enemyId, query, signal });
}
