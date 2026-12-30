/** Coach: a talk like the ones in the game. The common questions are answered with pictures from public data, everything else by the coach. */
import { $, avatar, html, icon, loadStyles, on, render, resultWord, sign, tierMark } from '../core/ui.js';
import { hero } from '../core/assets.js';
import { refreshProfiles, savedPlayers } from '../core/players.js';
import { shownName } from '../core/search.js';
import { plural } from '../lib/format.js';
import { askCoach, MAX_IMAGES, MAX_TEXT, readImage } from '../ai/ask.js';
import { says } from '../ai/cards.js';
import { legend, pictures } from '../ai/pictures.js';
import { QUICK } from '../ai/quick.js';
import { coachOrigin, newestReady } from '../ai/site.js';

export const title = 'Coach';

const TIME_LIMIT_MS = 75_000;
const FEW_LEFT = 3;

// The talk outlives the screen, so a look at a player's page does not end it. A turn is { text, images } or { answer }.
let talk = [];
let draft = { text: '', images: [] };
let asking = false;
let notice = '';
let redraw = () => {};

/** The question goes up, and the answer below it. find() resolves with an answer; when it fails, back(error) says what to do. */
async function answerWith(question, find, back) {
    talk.push(question);
    asking = true;
    notice = '';
    redraw(true);
    try {
        talk.push({ answer: await find() });
    } catch (error) {
        talk.pop();
        back(error);
    } finally {
        asking = false;
        redraw(true);
    }
}

function send() {
    const question = { text: draft.text.trim(), images: draft.images };
    if (asking || (!question.text && !question.images.length)) return;
    draft = { text: '', images: [] };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIME_LIMIT_MS);
    answerWith(question, async () => {
        const { answer, left } = await askCoach(talk, controller.signal);
        if (left !== null && left <= FEW_LEFT) notice = left ? `${plural(left, 'question')} left today.` : 'That was your last question for today.';
        return answer;
    // The question goes back into the box, to be sent again.
    }, (error) => { draft = question; notice = error.message; }).finally(() => clearTimeout(timer));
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
        if (draft.images.length >= MAX_IMAGES) { notice = `Up to ${MAX_IMAGES} screenshots at a time.`; break; }
        try {
            draft.images = [...draft.images, await readImage(file)];
        } catch { notice = 'That file is not a picture the coach can open.'; }
    }
    redraw();
}

function turnView(turn, last) {
    if (!turn.answer) return html`<div class="talk-you"><div class="says-line"><b>You</b>${turn.images.map((url) => html`<img src="${url}" alt="Your screenshot">`)}${turn.text ? html`<p>${turn.text}</p>` : ''}</div><span class="talk-head">${sign('home')}</span></div>`;
    const { reply, next } = turn.answer, small = legend(turn.answer);
    return html`${says('good', reply)}<div class="pics">${pictures(turn.answer)}${small ? html`<p class="small pic-legend">${small}</p>` : ''}
        ${last && next ? html`<button class="btn" type="button" data-quick="beat" data-about="${next}">${icon('aim')}Beat ${hero(next).name}</button>` : ''}</div>`;
}

const poster = (kind, { label, sign: name }) => html`<button class="btn poster" type="button" data-quick="${kind}">${icon(name, 26)}<span>${label}</span></button>`;

function mountTalk(section, signal, live) {
    render(section, html`<div class="stage"><div class="talk-log" data-log role="log" aria-label="Talk with the coach"></div>
        <div class="posters" data-posters>${Object.entries(QUICK).map(([kind, one]) => poster(kind, one))}${live ? html`<label class="btn poster">${icon('picture', 26)}<span>Read a screenshot</span><input class="sr-only" type="file" accept="image/png,image/jpeg,image/webp" multiple data-file></label>` : ''}</div>
        ${live ? html`<form class="talk-box" data-box>
            <div class="talk-shots" data-shots></div>
            <div class="talk-line"><label for="talk-text">To (Coach):</label>
                <textarea id="talk-text" rows="1" maxlength="${MAX_TEXT}" aria-label="Your question" enterkeyhint="send" data-text></textarea>
                <button class="btn btn-primary" type="submit" aria-label="Send" data-send>${icon('send', 22)}</button>
            </div>
        </form>` : ''}
        <p class="small talk-notice" role="status" data-notice></p></div>
        <div class="talk-foot"><p class="muted small">${live ? 'Your words and screenshots go to Anthropic, names in them to the Deadlock API. This site keeps neither. The coach can be wrong.' : 'From public matches of the last 30 days.'}</p>
            <button class="btn btn-quiet" type="button" data-new>New talk</button></div>`);
    const [log, posters, box, shots, text, button] = ['[data-log]', '[data-posters]', '[data-box]', '[data-shots]', '[data-text]', '[data-send]'].map((s) => $(s, section));
    const fit = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight}px`; };
    const ready = () => { button.disabled = asking || (!draft.text.trim() && !draft.images.length); };

    redraw = (follow = false) => {
        if (signal.aborted) return;
        render(log, html`${talk.length ? talk.map((turn, i) => turnView(turn, i === talk.length - 1)) : says('good', 'What do you need?')}
            ${asking ? says('plain', html`<span class="talk-wait"><i></i><i></i><i></i><span class="${talk.at(-1).images.length ? '' : 'sr-only'}">${talk.at(-1).images.length ? 'Reading your screenshot' : 'Thinking'}</span></span>`) : ''}`);
        posters.classList.toggle('is-small', talk.length > 0 || draft.images.length > 0);
        posters.hidden = asking;
        $('[data-notice]', section).textContent = notice;
        $('[data-new]', section).hidden = !talk.length || asking;
        if (live) {
            render(shots, draft.images.map((url, i) => html`<span><img src="${url}" alt="Screenshot ${i + 1}"><button type="button" data-drop="${i}" aria-label="Remove screenshot ${i + 1}">${icon('close', 16)}</button></span>`));
            if (text.value !== draft.text) text.value = draft.text;
            fit();
            ready();
        }
        // The new question at the top, with the answer below it.
        if (follow && talk.length) [...log.querySelectorAll('.talk-you')].at(-1)?.scrollIntoView({ block: 'start' });
    };

    on(section, 'click', '[data-quick]', (event, b) => quick(b.dataset.quick, Number(b.dataset.about) || null), { signal });
    on(section, 'click', '[data-new]', () => { talk = []; notice = ''; redraw(); }, { signal });
    if (live) {
        box.addEventListener('submit', (event) => { event.preventDefault(); send(); }, { signal });
        text.addEventListener('input', () => { draft.text = text.value; fit(); ready(); }, { signal });
        text.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(); }
        }, { signal });
        $('[data-file]', section).addEventListener('change', async (event) => { const files = [...event.target.files]; event.target.value = ''; await attach(files); text.focus({ preventScroll: true }); }, { signal });
        const pasted = (data) => [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));
        section.addEventListener('paste', (event) => {
            const files = pasted(event.clipboardData);
            if (files.length) { event.preventDefault(); attach(files); }
        }, { signal });
        section.addEventListener('dragover', (event) => event.preventDefault(), { signal });
        section.addEventListener('drop', (event) => { event.preventDefault(); attach(pasted(event.dataTransfer)); }, { signal });
        on(section, 'click', '[data-drop]', (event, b) => { draft.images = draft.images.filter((url, i) => i !== Number(b.dataset.drop)); redraw(); text.focus({ preventScroll: true }); }, { signal });
    }
    redraw();
}

/** The newest ready review of each saved player. */
async function showReviews(section, signal) {
    const ready = await newestReady();
    if (savedPlayers().some((p) => !p.avatar)) await refreshProfiles().catch(() => { /* keep the initials */ });
    const rows = savedPlayers().filter((p) => ready.has(p.accountId)).map((p) => ({ ...p, ...ready.get(p.accountId) }));
    if (signal.aborted || !rows.length) return;
    render(section, html`<div class="section-head"><h2>Match reviews</h2></div>
        <ul class="list">${rows.map(({ accountId, label, avatar: picture, match, review }) => html`<li><a class="list-row coach-review" href="#/match/${match}?focus=${accountId}">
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
