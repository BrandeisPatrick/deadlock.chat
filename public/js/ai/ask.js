/** Questions for the coach, with screenshots. The talk is kept in memory only and ends with the page. */
import { coachOrigin } from './site.js';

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
const isText = (value, longest) => typeof value === 'string' && value.length > 0 && value.length <= longest;
const isId = (value) => Number.isSafeInteger(value) && value > 0;
const isNumber = (value) => value === null || (Number.isFinite(value) && value >= 0);

/** Only the known shape reaches the page. */
export function isAnswer(a) {
    return isText(a?.reply, 3000) && Array.isArray(a.players) && a.players.length <= 12 && a.players.every((p) => isText(p?.name, 100) &&
        (p.accountId === null || isId(p.accountId)) && typeof p.unsure === 'boolean' && (p.heroId === null || isId(p.heroId)) && SIDES.includes(p.side) &&
        Array.isArray(p.tags) && p.tags.length <= 3 && p.tags.every((tag) => isText(tag, 60)) && Number.isSafeInteger(p.matches) && p.matches >= 0 &&
        [p.winRate, p.soulsPerMin, p.usualSouls].every(isNumber) && (p.kda === null || isText(p.kda, 30)) && (p.counter === null || isText(p.counter, 300)));
}

/** What the coach said, as text, so that a later question can build on it. */
function recall({ reply, players }) {
    const lines = players.map((p) => `${p.name} (${p.side}): ${[...p.tags, p.counter].filter(Boolean).join('. ') || 'no public matches found'}`);
    return [reply, ...lines].join('\n').slice(0, 4000);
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
