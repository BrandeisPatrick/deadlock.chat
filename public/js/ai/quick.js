/** The common questions, answered from public match data alone: no AI, no waiting, no cost. Same shape as an answer of the coach. Only a new review of a match is written by Claude. */
import { $, $$, avatar, debounce, html, on, openSheet, pickHero, rankTag, render } from '../core/ui.js';
import { hero, heroList, item } from '../core/assets.js';
import { getCounters, getHeroStats, getHistory, getItemStats, getMatch, getPlayerAverages, getPlayerMetrics, getRanks, searchPlayers } from '../core/deadlock.js';
import { savedPlayers } from '../core/players.js';
import { activity, shownName } from '../core/search.js';
import { heroKinds, KIND_NAMES } from '../lib/kinds.js';
import { counterRows, heroRates } from '../lib/stats.js';
import { heroAverages, strongest, STYLE, styleNumbers, styleOf, traitSpan, traitsOf, weakest } from '../lib/style.js';
import { isStandard } from '../lib/tiers.js';
import { itemLifts } from '../matchups/insight.js';
import { itemNumbers, typicalOrder } from '../stats/item-numbers.js';
import { keptReview, newReview } from './site.js';

const PICKS = 4;
const EACH_PHASE = 3;
const MATCHES = 6;
/** Saved players on buttons. The rest is found by name. */
const SAVED = 6;
/** Matches of one hero against another from which chance moves the win rate by less than a point. */
const ENOUGH = 10_000;
const inShop = (id) => (item(id)?.shopable ? item(id) : undefined);
/** Nothing is chosen yet: the coach asks back. */
export const ANY = 'any';
const answer = (parts) => ({ reply: '', steps: [], heroes: [], matchups: [], items: [], players: [], ...parts });

/** Who wins against a hero, and which items do. By what really happens, not by what the matchup adds: a weak hero that loses less than expected still loses. */
async function beat(heroId, signal) {
    const [counters, stats, usual, versus] = await Promise.all([getCounters({}, { signal }), getHeroStats({}, { signal }),
        ...[{}, { enemyIds: [heroId] }].map((filters) => getItemStats(filters, { signal }).catch(() => null))]);
    const { name } = hero(heroId);
    const matchups = counterRows(counters.data, heroRates(stats.data), heroId).filter((row) => row.matches >= ENOUGH)
        .map((row) => ({ heroId: row.heroId, enemyId: heroId, rate: 1 - row.rate, expected: 1 - row.expected })).sort((a, b) => b.rate - a.rate).slice(0, PICKS);
    const items = (itemLifts(usual?.data, versus?.data, inShop) ?? []).slice(0, PICKS).map((row) => ({ id: row.itemId, edge: row.lift }));
    return answer({ matchups, items, against: heroId, reply: matchups[0]?.rate > 0.5 ? `These win most against ${name}.` : `Nobody beats ${name} half the time. These come closest.` });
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

/** What somebody can like, and what the coach says to it. */
const LIKES = {
    carry: 'Farm first, then win the fights.', tank: 'They stand in front and take the hits.',
    support: 'They keep the team alive.', easy: 'Good ones to start with.'
};
const TASTE = 'What do you like to play?';

/** Which hero to play: first a question back, then the heroes of that kind that win most. */
async function play(kind, signal) {
    if (!Object.hasOwn(LIKES, kind)) return answer({ reply: TASTE, choice: { text: TASTE, kind: 'play', options: Object.keys(LIKES).map((like) => ({ text: KIND_NAMES[like], picture: like })) } });
    const [stats, averages] = await Promise.all([getHeroStats({}, { signal }), getPlayerAverages({ signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]) }).catch(() => null)]);
    const kinds = heroKinds(heroList(), averages?.data);
    const heroes = [...heroRates(stats.data)].filter(([id]) => kinds.get(id)?.includes(kind)).sort((a, b) => b[1] - a[1]).slice(0, PICKS).map(([heroId, rate]) => ({ heroId, rate, kinds: kinds.get(heroId) }));
    return answer({ heroes, reply: heroes.length ? LIKES[kind] : 'The numbers for that are not there right now.' });
}

/** What a habit means for the one who plays against it: what the coach says, and what to do. */
const HABITS = {
    'Farms heavily': ['A farmer. Hit early.', ['farm', 'Take their camps first'], ['push', 'Push before they are rich']],
    'Fights a lot': ['Always in a fight. Never go alone.', ['group', 'Fight with a friend near'], ['save', 'Keep an escape ready']],
    'Dies often': ['Falls a lot. Start your fights here.', ['fight', 'Open fights on them']],
    'Hard to kill': ['Hard to kill. Hit the others.', ['avoid', 'Leave them for last']],
    'On a losing streak': ['On a losing streak. Press early.', ['push', 'Take the first objective']]
};

/** The same for the letters: how the trait is called, what to do when it is the weakest, and when it is the strongest. */
const LETTERS = {
    aim: ['aim', ['fight', 'Fight from range, keep moving'], ['avoid', 'No duels in the open']],
    damage: ['damage', ['fight', 'Take the long fights'], ['save', 'Keep an escape ready']],
    farm: ['farming', ['farm', 'Stay ahead on souls'], ['push', 'Push before they are rich']],
    objectives: ['objectives', ['group', 'Leave your lane and help'], ['defend', 'Never leave your lane empty']],
    survival: ['staying alive', ['fight', 'Start your fights on them'], ['avoid', 'Go for their friends first']],
    denies: ['denying souls', ['farm', 'Farm your lane in peace'], ['farm', 'Secure your souls at once']]
};

/** The weakest and the strongest side of a player, in words and as orders; null without letters. */
function sides(traits) {
    const weak = weakest(traits), strong = strongest(traits);
    if (!traits.length) return null;
    const best = strong ? ` Strong at ${LETTERS[strong.key][0]}.` : '';
    return {
        reply: !weak ? 'Good at everything. Expect a hard game.' : `${weak.place < 25 ? 'Weak spot:' : 'Weakest at'} ${LETTERS[weak.key][0]}.${best}`,
        steps: [weak && LETTERS[weak.key][1], strong && LETTERS[strong.key][2]].filter(Boolean)
    };
}

/** What to say about a player whose habits are like everybody's: the hero to get ready for. */
function expected({ mains: [most], all }) {
    const { name } = hero(most.heroId), share = most.matches / all.matches;
    return share >= STYLE.main ? `Nearly always on ${name}. Get ready for that.` : share >= 0.3 ? `Most often on ${name}. Get ready for that.` : `Plays many heroes, ${name} the most.`;
}

/** What a question about a player asks first. */
const WHO = { scout: 'Who are you looking at?', review: 'Whose match?' };

/** Which player: the saved ones on buttons, all others by name. */
export const whose = (kind) => ({
    text: WHO[kind], kind, pick: 'player',
    options: savedPlayers().slice(0, SAVED).map(({ accountId, label, avatar: picture }) => ({ text: shownName(label, accountId).slice(0, 40), player: { accountId, name: shownName(label, accountId), picture: picture ?? '' } }))
});
const askWho = (kind, find) => async (player, signal) => (player === ANY ? answer({ reply: WHO[kind], choice: whose(kind) }) : find(player, signal));

/** How a player plays, from their public matches. */
async function scout({ accountId, name, picture }, signal) {
    // The averages only add to the answer, so it does not wait long for them.
    const soon = AbortSignal.any([signal, AbortSignal.timeout(4000)]);
    const averages = getPlayerAverages({ signal: soon }).catch(() => null), history = (await getHistory(accountId, { signal })).data, span = traitSpan(history);
    const [all, own] = await Promise.all([averages, span && getPlayerMetrics(accountId, span, { signal: soon }).catch(() => null)]);
    const style = styleOf(history, null, heroAverages(all?.data), (id) => hero(id).name, traitsOf(history, own?.data, all?.data));
    const numbers = styleNumbers(style), mains = style?.mains.map((row) => row.heroId) ?? [];
    const habits = numbers.tags.map((tag) => HABITS[tag]).filter(Boolean), both = sides(numbers.traits);
    return answer({
        reply: !style ? 'No regular matches to look at.' : both?.reply ?? habits[0]?.[0] ?? expected(style),
        steps: [...(both?.steps ?? []), ...habits.flatMap(([, ...steps]) => steps)].slice(0, 3).map(([sign, text]) => ({ sign, text })),
        players: [{ name, accountId, picture, unsure: false, heroId: null, side: 'unknown', ...numbers, counter: null, mains }],
        next: mains[0] ?? null
    });
}

/** The newest regular matches of a player, to choose one from. */
async function newest({ accountId, name }, signal) {
    const { data } = await getHistory(accountId, { signal });
    const matches = await Promise.all(data.filter(isStandard).slice(0, MATCHES).map(async (m) => ({
        matchId: m.matchId, accountId, heroId: m.heroId, win: m.win, notScored: m.notScored, kills: m.kills, deaths: m.deaths, assists: m.assists, at: m.startMs, ready: Boolean(await keptReview(m.matchId, { accountId }))
    })));
    return answer({ matches, reply: matches.length ? 'Which match do we go through?' : `No regular matches of ${name} to look at.` });
}

/** The review of a match from that list: the one that is there, or a new one. Fails with a message for the reader. */
export async function reviewOf({ matchId, accountId, heroId }, signal) {
    let record = await keptReview(matchId, { accountId });
    if (!record) {
        const match = await getMatch(matchId, { signal }).catch(() => null), player = match?.data.players.find((p) => p.accountId === accountId);
        if (!player) throw new Error('This match did not load. Try again, or choose another one.');
        record = await keptReview(matchId, player) ?? await newReview(matchId, player, signal);
    }
    const { review } = record.data;
    return answer({ reply: review.verdict, review: { ...review, matchId, accountId, heroId } });
}

/** A sheet to choose a player in: saved ones first, or by Steam name. Resolves with { accountId, name, picture } or null. */
export function pickPlayer(kind) {
    return new Promise((resolve) => {
        let chosen = null, rows = [], turn = 0;
        const search = new AbortController();
        const { body, close } = openSheet(WHO[kind], html`<label class="field"><span class="sr-only">Steam name</span><input type="search" class="input" placeholder="Steam name" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" data-filter></label><div data-found aria-live="polite"></div>`,
            { onClose: () => { search.abort(); resolve(chosen); } });
        const found = $('[data-found]', body), input = $('[data-filter]', body);
        const list = (next, none) => {
            rows = next;
            render(found, rows.length ? html`<ul class="list">${rows.map((p, i) => html`<li><button type="button" class="list-row" data-player="${i}">${avatar(p.picture, p.name)}<span class="grow stack-tight"><strong class="truncate">${p.name}</strong>${p.about ? html`<span class="meta truncate">${p.about}</span>` : ''}</span><span data-rank="${p.accountId}"></span></button></li>`)}</ul>` : html`<p class="muted">${none}</p>`);
            // The rank tells namesakes apart. The list works without it.
            const fill = ({ data }) => data.forEach(({ accountId, badge }) => { const place = badge && $(`[data-rank="${accountId}"]`, found); if (place) render(place, rankTag(badge)); });
            if (rows.length) getRanks(rows.map((p) => p.accountId), { signal: search.signal, onUpdate: fill }).then(fill).catch(() => {});
        };
        const saved = () => list(savedPlayers().map((p) => ({ accountId: p.accountId, name: shownName(p.label, p.accountId), picture: p.avatar })), 'Type a Steam name.');
        const look = debounce(async () => {
            const mine = ++turn, text = input.value.trim();
            if (text.length < 2) return saved();
            try {
                const { data } = await searchPlayers(text, { signal: search.signal });
                if (mine === turn) list(data.map((p) => ({ accountId: p.accountId, name: shownName(p.name, p.accountId), picture: p.avatar, about: activity(p) })), 'Nobody has that name.');
            } catch { if (mine === turn && !search.signal.aborted) list([], 'The search did not work. Try again.'); }
        }, 300);
        input.addEventListener('input', look);
        // Down and Up go through the list. Enter takes the player when there is only one, and goes to the list when there are more.
        body.addEventListener('keydown', (event) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key], all = $$('[data-player]', body), at = all.indexOf(document.activeElement);
            if (event.key === 'Enter' && document.activeElement === input) {
                event.preventDefault();
                if (all.length === 1) all[0].click(); else all[0]?.focus();
            } else if (step) {
                event.preventDefault();
                (at + step < 0 ? input : all[Math.min(at + step, all.length - 1)])?.focus();
            }
        });
        on(body, 'click', '[data-player]', (event, button) => { chosen = rows[Number(button.dataset.player)]; close(); });
        saved();
        if (matchMedia('(hover: hover)').matches) input.focus();
    });
}

/** Each: what it is called, its sign, what is chosen from a sheet first, the question as you would say it, and where the answer comes from. Without a sheet the coach asks back. live: only where the coach is there. */
export const QUICK = {
    play: { label: 'Pick a hero', sign: 'heroes', ask: (kind) => KIND_NAMES[kind] ?? 'Which hero should I play?', find: play },
    beat: { label: 'Beat a hero', sign: 'aim', choose: () => pickHero({ title: 'Who do you have to beat?' }), ask: (id) => `How do I beat ${hero(id).name}?`, find: beat },
    buy: { label: 'What to buy', sign: 'buy', choose: () => pickHero({ title: 'Which hero do you play?' }), ask: (id) => `What do I buy on ${hero(id).name}?`, find: buy },
    scout: { label: 'Scout a player', sign: 'search', ask: (p) => p.name ?? 'How does somebody play?', find: askWho('scout', scout) },
    review: { label: 'Review a match', sign: 'spark', live: true, ask: (p) => p.name ?? 'Go through a match with me.', find: askWho('review', newest) }
};
