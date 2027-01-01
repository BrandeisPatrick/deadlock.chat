/** Coach: a talk like the ones in the game. The common questions are answered with pictures from public data, everything else by the coach. */
import { $, $$, html, icon, loadStyles, on, pickHero, render, sign } from '../core/ui.js';
import { hero } from '../core/assets.js';
import { refreshProfiles, savedPlayers, setOwnAccount } from '../core/players.js';
import { plural } from '../lib/format.js';
import { readMatchAsk } from '../lib/match-ask.js';
import { mountBoard } from '../match/board.js';
import { askCoach, isAnswer, MAX_IMAGES, MAX_TEXT, readImage } from '../ai/ask.js';
import { cardsView, says, showCard, stepCard } from '../ai/cards.js';
import { choices, legend, pictures } from '../ai/pictures.js';
import { ANY, askedMatch, boardOf, pickPlayer, QUICK, reviewOf, whose } from '../ai/quick.js';
import { coachOrigin } from '../ai/site.js';

export const title = 'Coach';

const TIME_LIMIT_MS = 115_000;
const FEW_LEFT = 3;
/** About as high as the bars at the top and the bottom and the question box take from a phone. */
const BARS = 180;
const GOING = 'Going through the match';

/*
 * The talk outlives the screen, so a look at a player's page does not end it. A turn is { text, images } or { answer }. wait: what the coach does in the meantime. at: the card of a review that is open.
 * It also outlives a reload, because a phone drops a page that waits behind the game. It stays in this tab, without the pictures.
 */
const TALK_KEY = 'deadlock_talk';
let talk = readTalk();
// A question that the reload cut off goes back into the box. A match is chosen from its list again.
const cut = talk.length && !talk.at(-1).answer ? talk.pop() : null;
let draft = { text: cut && !cut.wait ? cut.text : '', images: [] };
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
    try { sessionStorage.setItem(TALK_KEY, JSON.stringify(talk.map((turn) => (turn.answer ? turn : { ...turn, images: [] })))); } catch { /* storage full or blocked: a reload ends the talk */ }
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
    // Which match somebody means is plain without the coach.
    const wanted = question.images.length ? null : readMatchAsk(question.text, savedPlayers().map((p) => ({ accountId: p.accountId, name: p.label })));
    if (wanted) findMatch(question, wanted); else put(question);
}

/** The question goes back into the box, to be sent again, in front of what was typed in the meantime. */
function giveBack(question, error) {
    draft = { text: [question.text, draft.text].filter(Boolean).join('\n').slice(0, MAX_TEXT), images: [...question.images, ...draft.images].slice(0, MAX_IMAGES) };
    notice = error.message;
}

function findMatch(question, wanted) {
    answerWith({ ...question, wait: wanted.look ? 'Looking for the match' : GOING }, () => askedMatch(wanted, AbortSignal.timeout(TIME_LIMIT_MS)), (error) => {
        // Only our own messages are for the reader.
        giveBack(question, error.name === 'Error' || error.name === 'ApiError' ? error : new Error('The match did not load. Try again.'));
    });
}

/** A question to the coach: from the box, or an answer that was tapped. */
function put(question) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIME_LIMIT_MS);
    answerWith(question, async () => {
        const { answer, left } = await askCoach(talk, controller.signal);
        if (left !== null && left <= FEW_LEFT) notice = left ? `${plural(left, 'question')} left today.` : 'That was your last question for today.';
        return answer;
    }, (error) => giveBack(question, error)).finally(() => clearTimeout(timer));
}

/** What an answer asks back, or null. To look at a match, the coach first has to know whose. */
const asksBack = (answer) => (answer?.choice?.pick === 'match' ? whose('review') : answer?.choice ?? null);

/** An answer that was tapped goes on where the question came from: a common one, or the coach. */
function choose(kind, i) {
    const choice = asksBack(talk.at(-1)?.answer), option = choice?.options[i];
    if (!option || asking) return;
    if (choice.mine && option.player) setOwnAccount(option.player.accountId);
    if (Object.hasOwn(QUICK, kind)) quick(kind, option.player ?? option.picture); else put({ text: option.text, images: [] });
}

/** An answer that is chosen from a list: a hero, or a player by name. */
async function pick(what, kind) {
    const { answer } = talk.at(-1);
    const chosen = await (what === 'player' ? pickPlayer(kind) : pickHero({ title: answer.choice.text }));
    // The talk can have gone on while the list was open.
    if (!chosen || asking || talk.at(-1)?.answer !== answer) return;
    if (what === 'player') {
        if (asksBack(answer).mine) setOwnAccount(chosen.accountId);
        quick(kind, chosen);
    } else put({ text: hero(chosen).name, images: [] });
}

/** A match that was tapped in a list. */
function choseMatch(matchId) {
    const match = talk.flatMap((turn) => turn.answer?.matches ?? []).findLast((m) => m.matchId === matchId);
    if (match) goThrough(match);
}

/** The coach goes through a match, or only shows it. */
function goThrough(match) {
    if (asking) return;
    const text = `${hero(match.heroId).name}, ${match.notScored ? 'not scored' : match.win ? 'win' : 'loss'}, ${[match.kills, match.deaths, match.assists].map((n) => n ?? '?').join('/')}`;
    if (match.look) { answerWith({ text, images: [] }, async () => boardOf(match), () => {}); return; }
    answerWith({ text, images: [], wait: match.ready ? '' : GOING }, async () => {
        const answer = await reviewOf(match, AbortSignal.timeout(TIME_LIMIT_MS));
        match.ready = true;
        return answer;
    }, (error) => { notice = error.message; });
}

/** The coach took somebody else for the one who asks. */
function notMe() {
    const { mine } = talk.at(-1)?.answer ?? {};
    if (!mine || asking) return;
    setOwnAccount(null);
    answerWith({ text: 'That is not me.', images: [] }, () => askedMatch({ matchId: null, accountId: null, mine: true, ...mine }, AbortSignal.timeout(TIME_LIMIT_MS)), (error) => { notice = error.message; });
}

async function quick(kind, chosen = null) {
    const { choose, ask, find, wait = '' } = QUICK[kind];
    const about = chosen ?? (choose ? await choose() : ANY);
    if (!about || asking) return;
    answerWith({ text: ask(about), images: [], wait }, () => find(about, AbortSignal.timeout(TIME_LIMIT_MS)), () => { notice = 'The numbers did not load. Try again.'; });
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

/** last: the newest turn. i: its place in the talk. */
function turnView(turn, i, last) {
    if (!turn.answer) return html`<div class="talk-you"><div class="says-line"><b>You</b>${turn.images.length ? html`<div class="talk-pics">${turn.images.map((url) => html`<img src="${url}" alt="Your screenshot">`)}</div>` : ''}${turn.text || !turn.images.length ? html`<p>${turn.text || 'A screenshot'}</p>` : ''}</div><span class="talk-head">${sign('home')}</span></div>`;
    const { reply, next, review: gone, match, mine, heroes: [pick] } = turn.answer, choice = asksBack(turn.answer), small = legend(turn.answer);
    const wrong = last && mine ? html`<div class="pics"><button class="btn" type="button" data-not-me>Not you?</button></div>` : '';
    if (gone) return html`<div class="talk-review" data-turn="${i}">${cardsView(gone, gone.heroId, { watch: true })}</div><div data-board="${i}"></div>${wrong}`;
    if (match) return html`${says('good', reply)}<div data-board="${i}"></div>${wrong}`;
    // One thing to press at a time: the answers to a question, or what to ask next.
    const more = last && !choice;
    return html`${says('good', reply)}<div class="pics">${pictures(turn.answer)}${small ? html`<p class="small pic-legend">${small}</p>` : ''}
        ${last && choice ? choices(choice, reply) : ''}
        ${more && next ? html`<button class="btn" type="button" data-quick="beat" data-about="${next}">${icon('aim')}Beat ${hero(next).name}</button>` : ''}
        ${more && pick ? html`<button class="btn" type="button" data-quick="buy" data-about="${pick.heroId}">${icon('buy')}What to buy on ${hero(pick.heroId).name}</button>` : ''}</div>${wrong}`;
}

const poster = (kind, { label, sign: name }) => html`<button class="btn poster" type="button" data-quick="${kind}">${icon(name, 26)}<span>${label}</span></button>`;

function mountTalk(section, signal, live) {
    const status = html`<p class="small talk-notice" role="status" data-notice></p>`;
    render(section, html`<div class="stage"><div class="talk-log" data-log role="log" aria-label="Talk with the coach"></div>
        <div class="posters" data-posters>${Object.entries(QUICK).filter(([, one]) => one.label && (live || !one.live)).map(([kind, one]) => poster(kind, one))}${live ? html`<label class="btn poster">${icon('picture', 26)}<span>Read a screenshot</span><input class="sr-only" type="file" accept="image/png,image/jpeg,image/webp" multiple data-file></label>` : ''}</div>
        ${live ? html`<form class="talk-box" data-box>${status}
            <div class="talk-shots" data-shots></div>
            <div class="talk-line">
                <label><textarea rows="1" maxlength="${MAX_TEXT}" aria-label="Your question" placeholder="Ask the coach" enterkeyhint="send" data-text></textarea></label>
                <button class="btn btn-primary" type="submit" aria-label="Send" data-send>${icon('send', 22)}</button>
            </div>
        </form>` : status}</div>
        <div class="talk-foot"><p class="muted small">${live ? 'Your words, screenshots and match stats go to Anthropic, names in screenshots to the Deadlock API. This site keeps none of it. The coach can be wrong.' : 'From public matches of the last 30 days.'}</p>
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

    // The matches that are open in the talk, by turn. They keep their place in time while the talk around them is drawn again.
    const boards = new Map();
    /** When the moment on the open card of a review was, null for a card without one. */
    const momentOf = ({ answer: { review: gone }, at = 0 }) => { const m = gone?.moments[at - 1]; return m && m.at < gone.durationS ? m.at : null; };
    function openBoard(turn) {
        const { review: gone, match } = turn.answer, { matchId, accountId } = gone ?? match, box = document.createElement('div'), life = new AbortController();
        box.className = 'board';
        const board = mountBoard(box, { matchId, accountId, reviewed: gone ? accountId : null, signal: AbortSignal.any([signal, life.signal]), onReview: live ? goThrough : null });
        const at = momentOf(turn);
        if (at !== null) board.seek(at);
        return { ...board, box, end: () => life.abort() };
    }
    function drawBoards() {
        for (const [turn, { end }] of boards) if (!talk.includes(turn)) { end(); boards.delete(turn); }
        for (const place of $$('[data-board]', log)) {
            const turn = talk[place.dataset.board];
            if (!boards.has(turn)) boards.set(turn, openBoard(turn));
            place.replaceWith(boards.get(turn).box);
        }
    }

    /** show: what has to be in sight afterwards, the last 'question' or the 'box' with its notice. */
    redraw = (show = '') => {
        if (signal.aborted) return;
        stage.classList.toggle('has-talk', talk.length > 0);
        const waiting = asking ? talk.at(-1).wait || (talk.at(-1).images.length ? 'Reading your screenshot' : '') : '';
        render(log, html`${talk.length ? talk.map((turn, i) => turnView(turn, i, i === talk.length - 1)) : says('good', 'What do you need?')}
            ${asking ? says('plain', html`<span class="talk-wait"><i></i><i></i><i></i><span class="${waiting ? '' : 'sr-only'}">${waiting || 'Thinking'}</span></span>`) : ''}`);
        $$('.talk-review', log).forEach((box) => showCard(box, talk[box.dataset.turn].at ?? 0));
        drawBoards();
        posters.classList.toggle('is-small', talk.length > 0 || draft.images.length > 0);
        // While the coach waits for an answer, only the answers are there to press.
        posters.hidden = asking || Boolean(asksBack(talk.at(-1)?.answer));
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
    on(section, 'click', '[data-pick]', (event, b) => pick(b.dataset.pick, b.dataset.kind), { signal });
    on(section, 'click', '[data-match]', (event, b) => choseMatch(Number(b.dataset.match)), { signal });
    on(section, 'click', '[data-not-me]', notMe, { signal });
    on(section, 'click', '[data-step]', (event, b) => {
        const box = b.closest('.talk-review'), turn = talk[box.dataset.turn];
        turn.at = stepCard(box, b);
        keepTalk();
        // The map goes along to the moment on the card.
        const at = momentOf(turn);
        if (at !== null) boards.get(turn)?.seek(at);
    }, { signal });
    on(section, 'click', '[data-watch]', (event, b) => {
        const { watch, box } = boards.get(talk[b.closest('.talk-review').dataset.turn]);
        watch(Number(b.dataset.watch));
        // On a phone both teams stand above the map. They come along.
        const top = (part) => $(part, box)?.getBoundingClientRect().top ?? 0;
        ($(top('.board-teams') < top('[data-board-map]') ? '.board-teams' : '[data-board-map]', box) ?? box).scrollIntoView({ block: 'start' });
    }, { signal });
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

export async function mount(root, { signal }) {
    await Promise.all([loadStyles('ai'), loadStyles('coach')]);
    if (signal.aborted) return;
    render(root, html`<div class="page-head"><h1>Coach</h1></div><section class="section talk" data-talk></section>`);
    mountTalk($('[data-talk]', root), signal, Boolean(coachOrigin()) && window.self === window.top);
    // Their pictures stand on the buttons when the coach asks for a player.
    if (savedPlayers().some((p) => !p.avatar)) refreshProfiles().catch(() => { /* keep the initials */ });
}
