/** Questions for the coach, with screenshots. */
import { hero, item } from '../core/assets.js';
import { KIND_NAMES } from '../lib/kinds.js';
import { TRAIT_NAMES, traitTier } from '../lib/style.js';
import { clock } from '../lib/format.js';
import { coachOrigin, isReview } from './site.js';

export const MAX_IMAGES = 3;
export const MAX_TEXT = 1000;
const MAX_TURNS = 9;
/** Names on a scoreboard stay readable at this size. */
const LONG_EDGE = 2000;
const MAX_BYTES = 700_000;

const failures = {
    daily: 'That was your last question for today. The coach is back tomorrow.',
    today: 'The coach has answered a lot today and needs some sleep. Try again tomorrow.',
    spent: 'The coach is taking a break. Everything the site could pay for is used up.',
    busy: 'One moment. The coach needs a few seconds between questions.',
    too_large: 'That is too much at once. Try fewer screenshots.',
    unreadable: 'The coach could not make sense of that. Try a sharper screenshot or another question.',
    unavailable: 'The coach is not available right now. Try again later.'
};

/** Draws the picture again as a smaller JPEG. That also drops hidden data such as the place where a photo was taken. */
export async function readImage(file) {
    const picture = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    let scale = Math.min(1, LONG_EDGE / Math.max(picture.width, picture.height));
    try {
        for (; ; scale *= 0.8) {
            canvas.width = Math.max(1, Math.round(picture.width * scale));
            canvas.height = Math.max(1, Math.round(picture.height * scale));
            const pen = canvas.getContext('2d');
            pen.fillStyle = '#fff';
            pen.fillRect(0, 0, canvas.width, canvas.height);
            pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
            for (const quality of [0.88, 0.72]) {
                const url = canvas.toDataURL('image/jpeg', quality);
                if (url.length * 0.75 < MAX_BYTES) return url;
            }
        }
    } finally { picture.close(); }
}

const SIDES = ['enemy', 'ally', 'you', 'unknown'];
const SIGNS = ['fight', 'farm', 'buy', 'avoid', 'push', 'defend', 'group', 'save'];
const isText = (value, longest) => typeof value === 'string' && value.length > 0 && value.length <= longest;
const isId = (value) => Number.isSafeInteger(value) && value > 0;
const isNumber = (value) => value === null || (Number.isFinite(value) && value >= 0);

const isRate = (value) => Number.isFinite(value) && value >= 0 && value <= 1;
const isTrait = (t) => Object.hasOwn(TRAIT_NAMES, t?.key) && Number.isFinite(t.place) && t.place >= 0 && t.place <= 100 && Number.isFinite(t.value) && t.value >= 0;
/** What stands on a button of a question: a hero by number, or a sign or a kind of hero by name. */
const isPicture = (value) => isId(value) || SIGNS.includes(value) || Object.hasOwn(KIND_NAMES, value);
const isPlayer = (p) => isId(p?.accountId) && isText(p.name, 100) && typeof p.picture === 'string';
const isList = (value, most, fits) => Array.isArray(value) && value.length <= most && value.every(fits);

/** Only the known shape reaches the page. */
export function isAnswer(a) {
    return isText(a?.reply, 300) && isList(a.steps, 3, (s) => SIGNS.includes(s?.sign) && isText(s.text, 60)) &&
        isList(a.heroes, 4, (h) => isId(h?.heroId) && isRate(h.rate) && (h.kinds === undefined || isList(h.kinds, 4, (kind) => Object.hasOwn(KIND_NAMES, kind)))) && isList(a.matchups, 4, (m) => isId(m?.heroId) && isId(m.enemyId) && isRate(m.rate)) &&
        isList(a.items, 4, (i) => isId(i?.id) && (i.edge === null || (Number.isFinite(i.edge) && Math.abs(i.edge) < 1))) &&
        isList(a.players, 8, (p) => isText(p?.name, 100) && (p.accountId === null || isId(p.accountId)) && typeof p.unsure === 'boolean' &&
            (p.heroId === null || isId(p.heroId)) && SIDES.includes(p.side) && isList(p.tags, 3, (tag) => isText(tag, 60)) && (p.traits === undefined || isList(p.traits, 6, isTrait)) && Number.isSafeInteger(p.matches) && p.matches >= 0 &&
            [p.winRate, p.soulsPerMin, p.usualSouls, p.fights, p.usualFights, p.deaths, p.usualDeaths].every(isNumber) && (p.counter === null || isText(p.counter, 100))) &&
        (a.against === undefined || a.against === null || isId(a.against)) &&
        (a.choice === undefined || a.choice === null || (isText(a.choice.text, 80) && (!a.choice.pick || ['hero', 'match', 'player'].includes(a.choice.pick)) && isList(a.choice.options, 6, (o) => isText(o?.text, 40) && (isPlayer(o.player) || isPicture(o.picture))))) &&
        (a.matches === undefined || isList(a.matches, 6, (m) => [m?.matchId, m?.accountId, m?.heroId].every(isId) && [m.win, m.notScored, m.ready].every((yes) => typeof yes === 'boolean') && [m.kills, m.deaths, m.assists, m.at].every((n) => Number.isFinite(n) && n >= 0))) &&
        (a.review === undefined || (isReview(a.review) && [a.review.matchId, a.review.accountId, a.review.heroId].every(isId))) &&
        (a.match === undefined || (isId(a.match?.matchId) && (a.match.accountId === null || isId(a.match.accountId)))) &&
        (a.mine === undefined || [a.mine?.last, a.mine?.look].every((yes) => typeof yes === 'boolean'));
}

/** A review as text. */
const retell = ({ heroId, won, durationS, kda, grades, moments, tip }) => [`Review of a match on ${hero(heroId).name}, ${won ? 'won' : 'lost'} after ${clock(durationS)}${kda ? `, ${kda}` : ''}.`,
    ...grades.map((g) => `${g.label}: ${g.value}, usually ${g.usual}, letter ${g.tier}`), ...moments.map((m) => `${clock(m.at)} ${m.title}: ${m.big}. ${m.detail}`), `To try next: ${tip.goal}`].join('\n');

/** What the coach said and showed, as text, so that a later question can build on it. */
function recall({ reply, steps, heroes, matchups, items, players, phases = [], matches = [], review = null, choice = null }) {
    const names = (list) => list.map(({ id }) => item(id)?.name).filter(Boolean).join(', ');
    return [reply, review && retell(review), ...steps.map((s) => s.text), ...heroes.map((h) => `${hero(h.heroId).name} wins ${(h.rate * 100).toFixed(1)}%`), ...matchups.map((m) => `${hero(m.heroId).name} wins ${(m.rate * 100).toFixed(1)}% against ${hero(m.enemyId).name}`),
        items.length && `Items: ${names(items)}`, ...phases.map((p) => `${p.label} items: ${names(p.items)}`),
        ...players.map((p) => `${p.name} (${p.side}): ${[...p.tags, p.traits?.length && p.traits.map((t) => `${TRAIT_NAMES[t.key].toLowerCase()} ${traitTier(t)}`).join(', '), p.counter].filter(Boolean).join('. ') || (p.accountId ? 'found' : 'not found')}`),
        ...matches.map((m) => `${hero(m.heroId).name} ${m.notScored ? 'not scored' : m.win ? 'won' : 'lost'} ${m.kills}/${m.deaths}/${m.assists}`),
        // worker/ask.mjs looks for these words.
        choice && `Asked back: ${choice.text} ${choice.options.map((o) => o.text).join(' / ')}`.trim()
    ].filter(Boolean).join('\n').slice(0, 4000);
}

/** The newest part of the talk that fits into one question: { role, text, images } for each turn. */
export function turnsOf(talk) {
    let room = MAX_IMAGES;
    const recent = talk.slice(-MAX_TURNS).toReversed().map((turn) => {
        if (turn.answer) return { role: 'assistant', text: recall(turn.answer) };
        const images = turn.images.slice(0, room);
        room -= images.length;
        const text = turn.text || (images.length ? '' : 'A screenshot that is no longer attached.');
        return { role: 'user', text, images: images.map((url) => url.slice(url.indexOf(',') + 1)) };
    }).toReversed();
    return recent[0].role === 'user' ? recent : recent.slice(1);
}

/** Sends the talk, whose last turn is the new question. No retries, redirects or shared caches. */
export async function askCoach(talk, signal) {
    let response;
    try {
        response = await fetch(coachOrigin() + '/ask', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turns: turnsOf(talk) }), signal,
            credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error'
        });
    } catch {
        throw new Error(signal.aborted ? 'That took too long. Please try again.' : 'The coach could not connect. Check your connection and try again.');
    }
    const body = await response.json().catch(() => null);
    if (!response.ok || !isAnswer(body?.answer)) {
        const reason = body?.error;
        throw new Error(typeof reason === 'string' && Object.hasOwn(failures, reason) ? failures[reason] : failures.unavailable);
    }
    return { answer: body.answer, left: Number.isSafeInteger(body.left) && body.left >= 0 ? body.left : null };
}
