/** Coach: ask a question, with screenshots, and find the match reviews. */
import { $, avatar, heroIcon, html, icon, loadStyles, on, render, resultWord } from '../core/ui.js';
import { hero } from '../core/assets.js';
import { refreshProfiles, savedPlayers } from '../core/players.js';
import { shownName } from '../core/search.js';
import { num, pct, plural } from '../lib/format.js';
import { askCoach, MAX_IMAGES, MAX_TEXT, readImage } from '../ai/ask.js';
import { coach, says } from '../ai/cards.js';
import { markdown } from '../ai/markdown.js';
import { coachOrigin, newestReady } from '../ai/site.js';

export const title = 'Coach';

const TIME_LIMIT_MS = 75_000;
const FEW_LEFT = 3;
const STARTERS = ['How do I beat these players?', 'What should I buy next?', 'What went wrong here?'];
const SIDES = { enemy: 'Enemy', ally: 'Your team', you: 'You', unknown: '' };

// The talk outlives the screen, so a look at a player's page does not end it. A turn is { text, images } or { answer }.
let talk = [];
let draft = { text: '', images: [] };
let asking = false;
let notice = '';
let redraw = () => {};

function playerCard(p) {
    const name = p.accountId ? html`<a href="#/player/${p.accountId}">${p.name}</a>` : p.name;
    const about = [p.heroId ? hero(p.heroId).name : '', SIDES[p.side]].filter(Boolean).join(' · ');
    const facts = [
        p.soulsPerMin !== null && `${num(p.soulsPerMin)} souls/min${p.usualSouls !== null ? `, usual ${num(p.usualSouls)}` : ''}`,
        p.kda !== null && `${p.kda} K/D/A`,
        p.winRate !== null && `${pct(p.winRate, 0)} wins`
    ].filter(Boolean).join(' · ');
    return html`<li class="talk-player">
        ${p.heroId ? heroIcon(p.heroId) : avatar('', p.name)}
        <div><h3>${name}</h3>${about ? html`<p class="muted small">${about}</p>` : ''}
            ${p.tags.length ? html`<p class="talk-tags">${p.tags.map((tag) => html`<span class="tag">${tag}</span>`)}</p>` : ''}
            ${p.counter ? html`<p class="talk-counter">${p.counter}</p>` : ''}
            <p class="muted small">${p.accountId ? html`${p.matches ? `Last ${plural(p.matches, 'match', 'matches')}: ${facts}.` : 'No recent matches on record.'}${p.unsure ? ' This may be another player with the same name.' : ''}` : 'No public matches found under this name.'}</p>
        </div></li>`;
}

function turnView(turn) {
    if (!turn.answer) return html`<div class="talk-you">${turn.images.map((url) => html`<img src="${url}" alt="Your screenshot">`)}${turn.text ? html`<p>${turn.text}</p>` : ''}</div>`;
    const { reply, players } = turn.answer;
    return html`<div class="says talk-says">${coach('good')}<div class="talk-bubble">${markdown(reply)}</div></div>
        ${players.length ? html`<ul class="talk-players">${players.map(playerCard)}</ul>` : ''}`;
}

async function send() {
    const text = draft.text.trim();
    if (asking || (!text && !draft.images.length)) return;
    const question = { text, images: draft.images };
    talk.push(question);
    draft = { text: '', images: [] };
    asking = true;
    notice = '';
    redraw(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIME_LIMIT_MS);
    try {
        const { answer, left } = await askCoach(talk, controller.signal);
        talk.push({ answer });
        if (left !== null && left <= FEW_LEFT) notice = left ? `${plural(left, 'question')} left today.` : 'That was your last question for today.';
    } catch (error) {
        // The question goes back into the box, to be sent again.
        talk.pop();
        draft = { text: question.text, images: question.images };
        notice = error.message;
    } finally {
        clearTimeout(timer);
        asking = false;
        redraw(true);
    }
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

function mountTalk(section, signal) {
    render(section, html`<div class="talk-log" data-log role="log" aria-label="Talk with the coach"></div>
        <form class="talk-box" data-box>
            <div class="talk-shots" data-shots></div>
            <div class="talk-line">
                <label class="btn talk-attach" title="Add screenshots">${icon('picture', 22)}<span class="sr-only">Add screenshots</span><input class="sr-only" type="file" accept="image/png,image/jpeg,image/webp" multiple data-file></label>
                <textarea class="input" rows="1" maxlength="${MAX_TEXT}" placeholder="Ask the coach" aria-label="Your question" enterkeyhint="send" data-text></textarea>
                <button class="btn btn-primary" type="submit" aria-label="Send" data-send>${icon('send', 22)}</button>
            </div>
            <p class="small" role="status" data-notice></p>
        </form>
        <div class="talk-foot"><p class="muted small">Your question and screenshots go to Anthropic to be read. This site does not keep them. Player names are looked up in public match data. The coach can be wrong.</p>
            <button class="btn btn-quiet" type="button" data-new>New talk</button></div>`);
    const [log, box, shots, text, button] = ['[data-log]', '[data-box]', '[data-shots]', '[data-text]', '[data-send]'].map((s) => $(s, section));
    const fit = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight + 2}px`; };
    const ready = () => { button.disabled = asking || (!draft.text.trim() && !draft.images.length); };

    redraw = (follow = false) => {
        if (signal.aborted) return;
        render(log, talk.length ? html`${talk.map(turnView)}${asking ? html`<div class="says talk-says">${coach('plain')}<p class="talk-wait">${talk.at(-1).images.length ? 'Reading your screenshot and looking up the players. This can take half a minute.' : 'Thinking…'}</p></div>` : ''}`
            : html`${says('good', 'Show me a screenshot of your lobby or the scoreboard. I look up how your opponents play and tell you how to beat them.')}
                <div class="talk-starters">${STARTERS.map((line) => html`<button class="btn" type="button" data-starter>${line}</button>`)}</div>`);
        render(shots, draft.images.map((url, i) => html`<span><img src="${url}" alt="Screenshot ${i + 1}"><button type="button" data-drop="${i}" aria-label="Remove screenshot ${i + 1}">${icon('close', 16)}</button></span>`));
        if (text.value !== draft.text) text.value = draft.text;
        $('[data-notice]', section).textContent = notice;
        $('[data-new]', section).hidden = !talk.length || asking;
        fit();
        ready();
        // The new question at the top, with the answer below it.
        if (follow && talk.length) [...log.querySelectorAll('.talk-you')].at(-1)?.scrollIntoView({ block: 'start' });
    };

    box.addEventListener('submit', (event) => { event.preventDefault(); send(); }, { signal });
    text.addEventListener('input', () => { draft.text = text.value; fit(); ready(); }, { signal });
    text.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(); }
    }, { signal });
    $('[data-file]', section).addEventListener('change', async (event) => { const files = [...event.target.files]; event.target.value = ''; await attach(files); text.focus({ preventScroll: true }); }, { signal });
    const pictures = (data) => [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    section.addEventListener('paste', (event) => {
        const files = pictures(event.clipboardData);
        if (files.length) { event.preventDefault(); attach(files); }
    }, { signal });
    section.addEventListener('dragover', (event) => event.preventDefault(), { signal });
    section.addEventListener('drop', (event) => { event.preventDefault(); attach(pictures(event.dataTransfer)); }, { signal });
    on(section, 'click', '[data-drop]', (event, b) => { draft.images = draft.images.filter((url, i) => i !== Number(b.dataset.drop)); redraw(); text.focus({ preventScroll: true }); }, { signal });
    on(section, 'click', '[data-starter]', (event, b) => { draft.text = b.textContent; redraw(); text.focus(); }, { signal });
    on(section, 'click', '[data-new]', () => { talk = []; notice = ''; redraw(); text.focus(); }, { signal });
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
            ${avatar(picture, shownName(label, accountId))}<span><strong>${shownName(label, accountId)}</strong> ${resultWord(review)}${review.kda ? html` <span class="meta">${review.kda}</span>` : ''}<span class="coach-verdict">${review.verdict}</span></span>${icon('chevron', 16)}</a></li>`)}</ul>`);
}

export async function mount(root, { signal }) {
    await Promise.all([loadStyles('ai'), loadStyles('coach')]);
    if (signal.aborted) return;
    render(root, html`<div class="page-head"><h1>Coach</h1></div><div class="coach-page"><section class="section talk" data-talk></section><section class="section" data-reviews></section></div>`);
    const section = $('[data-talk]', root);
    if (coachOrigin() && window.self === window.top) mountTalk(section, signal);
    else render(section, says('plain', 'I am not on duty yet. Soon you can show me a screenshot of your lobby, and I will tell you how to beat the players in it.'));
    await showReviews($('[data-reviews]', root), signal);
}
