/** Coach: a talk like the ones in the game. The common questions are answered with pictures from public data, everything else by the coach. */
import { $, avatar, html, icon, loadStyles, on, pickHero, render, resultWord, sign, tierMark } from '../core/ui.js';
import { hero } from '../core/assets.js';
import { refreshProfiles, savedPlayers } from '../core/players.js';
import { shownName } from '../core/search.js';
import { plural } from '../lib/format.js';
import { askCoach, isAnswer, MAX_IMAGES, MAX_TEXT, readImage } from '../ai/ask.js';
import { says } from '../ai/cards.js';
import { choices, legend, pictures } from '../ai/pictures.js';
import { QUICK } from '../ai/quick.js';
import { coachOrigin, newestReady } from '../ai/site.js';

export const title = 'Coach';

const TIME_LIMIT_MS = 115_000;
const FEW_LEFT = 3;
/** About as high as the bars at the top and the bottom and the question box take from a phone. */
const BARS = 180;

/*
 * The talk outlives the screen, so a look at a player's page does not end it. A turn is { text, images } or { answer }.
 * It also outlives a reload, because a phone drops a page that waits behind the game. It stays in this tab, without the pictures.
 */
const TALK_KEY = 'deadlock_talk';
let talk = readTalk();
// A question that the reload cut off goes back into the box.
let draft = { text: talk.length && !talk.at(-1).answer ? talk.pop().text : '', images: [] };
let asking = false;
let notice = '';
let redraw = () => {};

function readTalk() {
    try {
        const kept = JSON.parse(sessionStorage.getItem(TALK_KEY));
        const fits = (turn) => (turn?.answer ? isAnswer(turn.answer) : typeof turn?.text === 'string' && Array.isArray(turn.images));
        return Array.isArray(kept) && kept.every(fits) ? kept : [];
    } catch { return []; }
}

function keepTalk() {
    try { sessionStorage.setItem(TALK_KEY, JSON.stringify(talk.map((turn) => (turn.answer ? turn : { text: turn.text, images: [] })))); } catch { /* storage full or blocked: a reload ends the talk */ }
}

/** The question goes up, and the answer below it. find() resolves with an answer; when it fails, back(error) says what to do. */
async function answerWith(question, find, back) {
    talk.push(question);
    asking = true;
    notice = '';
    let show = 'question';
    keepTalk();
    redraw(show);
    try {
        talk.push({ answer: await find() });
    } catch (error) {
        talk.pop();
        back(error);
        show = 'box';
    } finally {
        asking = false;
        keepTalk();
        redraw(show);
    }
}

function send() {
    const question = { text: draft.text.trim(), images: draft.images };
    if (asking || (!question.text && !question.images.length)) return;
    draft = { text: '', images: [] };
    put(question);
}

/** A question to the coach: from the box, or an answer that was tapped. */
function put(question) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIME_LIMIT_MS);
    answerWith(question, async () => {
        const { answer, left } = await askCoach(talk, controller.signal);
        if (left !== null && left <= FEW_LEFT) notice = left ? `${plural(left, 'question')} left today.` : 'That was your last question for today.';
        return answer;
    // The question goes back into the box, to be sent again, in front of what was typed in the meantime.
    }, (error) => {
        draft = { text: [question.text, draft.text].filter(Boolean).join('\n').slice(0, MAX_TEXT), images: [...question.images, ...draft.images].slice(0, MAX_IMAGES) };
        notice = error.message;
    }).finally(() => clearTimeout(timer));
}

/** An answer that was tapped goes on where the question came from: a common one, or the coach. */
function choose(kind, i) {
    const option = talk.at(-1)?.answer?.choice?.options[i];
    if (!option || asking) return;
    if (Object.hasOwn(QUICK, kind)) quick(kind, option.picture); else put({ text: option.text, images: [] });
}

/** The coach wants to know which hero, or which match. */
async function pick(what) {
    if (what === 'match') return quick('review');
    const id = await pickHero({ title: talk.at(-1)?.answer?.choice?.text ?? 'Choose a hero' });
    // The talk can have gone on while the list was open.
    if (id && !asking && talk.at(-1)?.answer?.choice?.pick === 'hero') put({ text: hero(id).name, images: [] });
}

async function quick(kind, chosen = null) {
    const { choose, ask, find } = QUICK[kind];
    const about = chosen ?? await choose();
    if (!about || asking) return;
    answerWith({ text: ask(about), images: [] }, () => find(about, AbortSignal.timeout(TIME_LIMIT_MS)), () => { notice = 'The numbers did not load. Try again.'; });
}

async function attach(files) {
    notice = '';
    for (const file of files) {
        const picture = draft.images.length < MAX_IMAGES && await readImage(file).catch(() => '');
        if (picture === '') { notice = 'That file is not a picture the coach can open.'; continue; }
        // Counted again: more pictures can have come in while this one was read.
        if (draft.images.length >= MAX_IMAGES) { notice = `Up to ${MAX_IMAGES} screenshots at a time.`; break; }
        draft.images = [...draft.images, picture];
    }
    redraw();
}

function turnView(turn, last) {
    if (!turn.answer) return html`<div class="talk-you"><div class="says-line"><b>You</b>${turn.images.length ? html`<div class="talk-pics">${turn.images.map((url) => html`<img src="${url}" alt="Your screenshot">`)}</div>` : ''}${turn.text || !turn.images.length ? html`<p>${turn.text || 'A screenshot'}</p>` : ''}</div><span class="talk-head">${sign('home')}</span></div>`;
    const { reply, next, choice, heroes: [pick] } = turn.answer, small = legend(turn.answer);
    // One thing to press at a time: the answers to a question, or what to ask next.
    const more = last && !choice;
    return html`${says('good', reply)}<div class="pics">${pictures(turn.answer)}${small ? html`<p class="small pic-legend">${small}</p>` : ''}
        ${last && choice ? choices(choice, reply) : ''}
        ${more && next ? html`<button class="btn" type="button" data-quick="beat" data-about="${next}">${icon('aim')}Beat ${hero(next).name}</button>` : ''}
        ${more && pick ? html`<button class="btn" type="button" data-quick="buy" data-about="${pick.heroId}">${icon('buy')}What to buy on ${hero(pick.heroId).name}</button>` : ''}</div>`;
}

const poster = (kind, { label, sign: name }) => html`<button class="btn poster" type="button" data-quick="${kind}">${icon(name, 26)}<span>${label}</span></button>`;

function mountTalk(section, signal, live) {
    const status = html`<p class="small talk-notice" role="status" data-notice></p>`;
    render(section, html`<div class="stage"><div class="talk-log" data-log role="log" aria-label="Talk with the coach"></div>
        <div class="posters" data-posters>${Object.entries(QUICK).map(([kind, one]) => poster(kind, one))}${live ? html`<label class="btn poster">${icon('picture', 26)}<span>Read a screenshot</span><input class="sr-only" type="file" accept="image/png,image/jpeg,image/webp" multiple data-file></label>` : ''}</div>
        ${live ? html`<form class="talk-box" data-box>${status}
            <div class="talk-shots" data-shots></div>
            <div class="talk-line">
                <label><textarea rows="1" maxlength="${MAX_TEXT}" aria-label="Your question" placeholder="Ask the coach" enterkeyhint="send" data-text></textarea></label>
                <button class="btn btn-primary" type="submit" aria-label="Send" data-send>${icon('send', 22)}</button>
            </div>
        </form>` : status}</div>
        <div class="talk-foot"><p class="muted small">${live ? 'Your words and screenshots go to Anthropic, names in them to the Deadlock API. This site keeps neither. The coach can be wrong.' : 'From public matches of the last 30 days.'}</p>
            <button class="btn btn-quiet" type="button" data-new>New talk</button></div>`);
    const [stage, log, posters, box, shots, text, button] = ['.stage', '[data-log]', '[data-posters]', '[data-box]', '[data-shots]', '[data-text]', '[data-send]'].map((s) => $(s, section));
    // The box grows with the words. A browser that cannot do that by itself is only made to measure when the height can have changed.
    let long = 0;
    const fit = CSS.supports('field-sizing', 'content') ? () => {} : () => {
        const { length } = text.value;
        if (length < long) text.style.height = '';
        if (text.scrollHeight > text.clientHeight) text.style.height = `${text.scrollHeight}px`;
        long = length;
    };
    const ready = () => { button.disabled = asking || (!draft.text.trim() && !draft.images.length); };

    /** show: what has to be in sight afterwards, the last 'question' or the 'box' with its notice. */
    redraw = (show = '') => {
        if (signal.aborted) return;
        stage.classList.toggle('has-talk', talk.length > 0);
        render(log, html`${talk.length ? talk.map((turn, i) => turnView(turn, i === talk.length - 1)) : says('good', 'What do you need?')}
            ${asking ? says('plain', html`<span class="talk-wait"><i></i><i></i><i></i><span class="${talk.at(-1).images.length ? '' : 'sr-only'}">${talk.at(-1).images.length ? 'Reading your screenshot' : 'Thinking'}</span></span>`) : ''}`);
        posters.classList.toggle('is-small', talk.length > 0 || draft.images.length > 0);
        // While the coach waits for an answer, only the answers are there to press.
        posters.hidden = asking || Boolean(talk.at(-1)?.answer?.choice);
        $('[data-notice]', section).textContent = notice;
        $('[data-new]', section).hidden = !talk.length || asking;
        if (live) {
            render(shots, draft.images.map((url, i) => html`<span><img src="${url}" alt="Screenshot ${i + 1}"><button type="button" data-drop="${i}" aria-label="Remove screenshot ${i + 1}">${icon('close', 16)}</button></span>`));
            if (text.value !== draft.text) text.value = draft.text;
            fit();
            ready();
        }
        if (show === 'question') {
            // The new question at the top, with the answer below it. Pictures can fill a phone; then the answer goes to the top.
            const asked = [...log.querySelectorAll('.talk-you')].at(-1);
            (asked.offsetHeight > (innerHeight - BARS) / 3 ? asked.nextElementSibling : asked)?.scrollIntoView({ block: 'start' });
        } else if (show === 'box') (box ?? $('[data-notice]', section)).scrollIntoView({ block: 'nearest' });
    };

    on(section, 'click', '[data-quick]', (event, b) => quick(b.dataset.quick, Number(b.dataset.about) || null), { signal });
    on(section, 'click', '[data-choice]', (event, b) => choose(b.dataset.kind, Number(b.dataset.choice)), { signal });
    on(section, 'click', '[data-pick]', (event, b) => pick(b.dataset.pick), { signal });
    on(section, 'click', '[data-new]', () => { talk = []; notice = ''; keepTalk(); redraw(); }, { signal });
    if (live) {
        box.addEventListener('submit', (event) => { event.preventDefault(); send(); }, { signal });
        text.addEventListener('input', () => { draft.text = text.value; fit(); ready(); }, { signal });
        text.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(); }
        }, { signal });
        $('[data-file]', section).addEventListener('change', async (event) => { const files = [...event.target.files]; event.target.value = ''; await attach(files); text.focus({ preventScroll: true }); }, { signal });
        const pasted = (data) => [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));
        // Anywhere on the page, but not into an open sheet.
        document.addEventListener('paste', (event) => {
            const files = pasted(event.clipboardData);
            if (files.length && !$('dialog[open]')) { event.preventDefault(); attach(files); }
        }, { signal });
        const dragging = (yes) => stage.classList.toggle('is-drop', yes);
        document.addEventListener('dragover', (event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); dragging(true); } }, { signal });
        document.addEventListener('dragleave', (event) => { if (!event.relatedTarget) dragging(false); }, { signal });
        document.addEventListener('drop', (event) => {
            const { files } = event.dataTransfer;
            dragging(false);
            if (files.length) { event.preventDefault(); attach(files); }
        }, { signal });
        on(section, 'click', '[data-drop]', (event, b) => { notice = ''; draft.images = draft.images.filter((url, i) => i !== Number(b.dataset.drop)); redraw(); text.focus({ preventScroll: true }); }, { signal });
    }
    redraw();
}

/** The newest ready review of each saved player. */
async function showReviews(section, signal) {
    const ready = await newestReady();
    if (savedPlayers().some((p) => !p.avatar)) await refreshProfiles().catch(() => { /* keep the initials */ });
    const rows = savedPlayers().filter((p) => ready.has(p.accountId)).map((p) => ({ ...p, ...ready.get(p.accountId) }));
    if (signal.aborted || !rows.length) return;
    render(section, html`<div class="section-head"><h2>${rows.every((p) => p.sample) ? 'Example reviews' : 'Match reviews'}</h2></div>
        <ul class="list">${rows.map(({ accountId, label, avatar: picture, match, review }) => html`<li><a class="list-row coach-review" href="#/match/${match}?focus=${accountId}&review=1">
            ${avatar(picture, shownName(label, accountId))}<span class="grow stack-tight"><strong class="truncate">${shownName(label, accountId)}</strong><span class="meta">${resultWord(review)} ${review.kda ?? ''}</span></span>
            <span class="coach-letters">${review.grades.map((g) => html`<span title="${g.label}">${tierMark(g, 'sm')}</span>`)}</span>${icon('chevron', 16)}</a></li>`)}</ul>`);
}

export async function mount(root, { signal }) {
    await Promise.all([loadStyles('ai'), loadStyles('coach')]);
    if (signal.aborted) return;
    render(root, html`<div class="page-head"><h1>Coach</h1></div><div class="coach-page"><section class="section talk" data-talk></section><section class="section" data-reviews></section></div>`);
    mountTalk($('[data-talk]', root), signal, Boolean(coachOrigin()) && window.self === window.top);
    await showReviews($('[data-reviews]', root), signal);
}
