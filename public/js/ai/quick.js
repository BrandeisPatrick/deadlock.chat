/** The common questions, answered from public match data alone: no AI, no waiting, no cost. Same shape as an answer of the coach. */
import { $, avatar, debounce, html, on, openSheet, pickHero, render } from '../core/ui.js';
import { hero, item } from '../core/assets.js';
import { getCounters, getHeroStats, getHistory, getItemStats, getPlayerAverages, searchPlayers } from '../core/deadlock.js';
import { savedPlayers } from '../core/players.js';
import { shownName } from '../core/search.js';
import { counterRows, heroRates } from '../lib/stats.js';
import { heroAverages, styleNumbers, styleOf } from '../lib/style.js';
import { itemLifts } from '../matchups/insight.js';
import { itemNumbers, typicalOrder } from '../stats/item-numbers.js';

const PICKS = 4;
const EACH_PHASE = 3;
/** Matches of one hero against another from which chance moves the win rate by less than a point. */
const ENOUGH = 10_000;
const inShop = (id) => (item(id)?.shopable ? item(id) : undefined);
const answer = (parts) => ({ reply: '', steps: [], heroes: [], matchups: [], items: [], players: [], ...parts });

/** Who wins against a hero, and which items do. By what really happens, not by what the matchup adds: a weak hero that loses less than expected still loses. */
async function beat(heroId, signal) {
    const [counters, stats, usual, versus] = await Promise.all([getCounters({}, { signal }), getHeroStats({}, { signal }),
        ...[{}, { enemyIds: [heroId] }].map((filters) => getItemStats(filters, { signal }).catch(() => null))]);
    const { name } = hero(heroId);
    const matchups = counterRows(counters.data, heroRates(stats.data), heroId).filter((row) => row.matches >= ENOUGH)
        .map((row) => ({ heroId: row.heroId, enemyId: heroId, rate: 1 - row.rate, expected: 1 - row.expected })).sort((a, b) => b.rate - a.rate).slice(0, PICKS);
    const items = (itemLifts(usual?.data, versus?.data, inShop) ?? []).slice(0, PICKS).map((row) => ({ id: row.itemId, edge: row.lift }));
    return answer({ matchups, items, reply: matchups[0]?.rate > 0.5 ? `These win most against ${name}.` : `Nobody beats ${name} half the time. These come closest.` });
}

/** The common items of a hero that win most, in the order they are bought. */
async function buy(heroId, signal) {
    const [rows, stats] = await Promise.all([getItemStats({ heroId }, { signal }), getHeroStats({}, { signal })]);
    const entries = itemNumbers(rows.data, inShop, stats.data.find((row) => row.hero_id === heroId)?.matches);
    const phases = typicalOrder(entries).map(({ label, items }) => ({
        label, items: items.filter((entry) => entry.edge > 0).sort((a, b) => b.edge - a.edge).slice(0, EACH_PHASE).sort((a, b) => a.buyTime - b.buyTime).map(({ id, edge }) => ({ id, edge }))
    })).filter((phase) => phase.items.length);
    return answer({ phases, heroId, reply: phases.length ? `The usual buys that win most on ${hero(heroId).name}.` : `Too few matches on ${hero(heroId).name} to say.` });
}

/** What a habit means for the one who plays against it: what the coach says, and what to do. */
const HABITS = {
    'Farms heavily': ['A farmer. Hit early.', ['farm', 'Take their camps first'], ['push', 'Push before they are rich']],
    'Fights a lot': ['Always in a fight. Never go alone.', ['group', 'Fight with a friend near'], ['save', 'Keep an escape ready']],
    'Dies often': ['Falls a lot. Start your fights here.', ['fight', 'Open fights on them']],
    'Hard to kill': ['Hard to kill. Hit the others.', ['avoid', 'Leave them for last']],
    'On a losing streak': ['On a losing streak. Press early.', ['push', 'Take the first objective']]
};

/** How a player plays, from their public matches. */
async function scout({ accountId, name, picture }, signal) {
    const [history, averages] = await Promise.all([getHistory(accountId, { signal }), getPlayerAverages({ signal }).catch(() => null)]);
    const style = styleOf(history.data, null, heroAverages(averages?.data), (id) => hero(id).name);
    const numbers = styleNumbers(style), mains = style?.mains.map((row) => row.heroId) ?? [];
    const habits = numbers.tags.map((tag) => HABITS[tag]).filter(Boolean);
    return answer({
        reply: !style ? 'No matches to go by.' : habits.length ? habits[0][0] : mains[0] ? `Expect ${hero(mains[0]).name}. No clear weak spot.` : 'No strong habit.',
        steps: habits.flatMap(([, ...steps]) => steps).slice(0, 3).map(([sign, text]) => ({ sign, text })),
        players: [{ name, accountId, picture, unsure: false, heroId: null, side: 'unknown', ...numbers, counter: null, mains }],
        next: mains[0] ?? null
    });
}

/** A sheet to choose a player in: saved ones first, or by Steam name. Resolves with { accountId, name, picture } or null. */
function pickPlayer() {
    return new Promise((resolve) => {
        let chosen = null, rows = [], turn = 0;
        const search = new AbortController();
        const { body, close } = openSheet('Who are you looking at?', html`<label class="field"><span class="sr-only">Steam name</span><input type="search" class="input" placeholder="Steam name" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" data-filter></label><div data-found aria-live="polite"></div>`,
            { onClose: () => { search.abort(); resolve(chosen); } });
        const found = $('[data-found]', body), input = $('[data-filter]', body);
        const list = (next, none) => {
            rows = next;
            render(found, rows.length ? html`<ul class="list">${rows.map((p, i) => html`<li><button type="button" class="list-row" data-player="${i}">${avatar(p.picture, p.name)}<strong class="truncate">${p.name}</strong></button></li>`)}</ul>` : html`<p class="muted">${none}</p>`);
        };
        const saved = () => list(savedPlayers().map((p) => ({ accountId: p.accountId, name: shownName(p.label, p.accountId), picture: p.avatar })), 'Type a Steam name.');
        const look = debounce(async () => {
            const mine = ++turn, text = input.value.trim();
            if (text.length < 2) return saved();
            try {
                const { data } = await searchPlayers(text, { signal: search.signal });
                if (mine === turn) list(data.map((p) => ({ accountId: p.accountId, name: shownName(p.name, p.accountId), picture: p.avatar })), 'Nobody has that name.');
            } catch { if (mine === turn && !search.signal.aborted) list([], 'The search did not work. Try again.'); }
        }, 300);
        input.addEventListener('input', look);
        on(body, 'click', '[data-player]', (event, button) => { chosen = rows[Number(button.dataset.player)]; close(); });
        saved();
        if (matchMedia('(hover: hover)').matches) input.focus();
    });
}

/** Each: what it is called, its sign, what has to be chosen first, the question as you would say it, and where the answer comes from. */
export const QUICK = {
    beat: { label: 'Beat a hero', sign: 'aim', choose: () => pickHero({ title: 'Who do you have to beat?' }), ask: (id) => `How do I beat ${hero(id).name}?`, find: beat },
    buy: { label: 'What to buy', sign: 'buy', choose: () => pickHero({ title: 'Which hero do you play?' }), ask: (id) => `What do I buy on ${hero(id).name}?`, find: buy },
    scout: { label: 'Scout a player', sign: 'search', choose: pickPlayer, ask: (p) => `How does ${p.name} play?`, find: scout }
};
