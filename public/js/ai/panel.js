/**
 * The "AI review" section of the match page.
 *
 * Uses the visitor's own key when there is one, else the key the site provides. Finished
 * reviews are saved, so opening the match again shows the text instead of paying twice.
 */
import { $, copyText, html, icon, loadStyles, on, render, toast } from '../core/ui.js';
import { store } from '../core/store.js';
import { clock, compact, timeAgo } from '../lib/format.js';
import { modelLabel } from './claude.js';
import { AiError, FIX_IN_SETTINGS } from './errors.js';
import { aiConfig } from './keys.js';
import { markdown } from './markdown.js';
import { buildAnalysisPrompt } from './prompt.js';
import { PROVIDERS, streamChat } from './providers.js';
import { siteReview, siteStatus } from './site.js';

/** Rough size of a token in this number-heavy text. */
const CHARS_PER_TOKEN = 2.7;

const QUESTIONS = {
    player: ['What should I have bought against this team?', 'How should I have played my lane?', 'Which of my deaths cost the most?'],
    team: ['Which fight decided the match?', 'Who had the hardest lane, and why?', 'Which objectives were lost too cheaply?']
};
/** Street Brawl has no lanes, and its record does not say which objectives were really taken. */
const BRAWL_QUESTIONS = {
    player: ['What should I have bought against this team?', 'Which enemy was my hardest matchup?', 'Which of my deaths cost the most?'],
    team: ['Which fight decided the match?', 'Who had the hardest matchup, and why?', 'Which item choices made the difference?']
};
const ANSWER_STYLE = 'Answer from the match record in under 150 words. Start with the answer. No headings.';

const mounted = new WeakMap();
let abilities;

/** Ability descriptions make the review better, but it works without them. */
function loadAbilities() {
    abilities ??= fetch('/data/abilities.json')
        .then((response) => response.json())
        .then((rows) => new Map(rows.map((row) => [row.id, row.text])))
        .catch(() => { abilities = undefined; });
    return abilities;
}

/** Lets Stop work while waiting for something that cannot be cancelled itself. */
function orAbort(promise, signal) {
    return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        promise.then(resolve, reject);
    });
}

const settingsUrl = () => `#/settings?back=${encodeURIComponent(location.hash)}`;
const settingsLink = (text, className = 'link') => html`<a class="${className}" href="${settingsUrl()}" data-settings>${text}</a>`;
const note = (usage) => html`<p class="muted small">Written by AI. It can be wrong, and it saw only the match record: no replay, no positions, no voice chat.${usage?.input && usage.output ? ` It used ${compact(usage.input)} tokens in and ${compact(usage.output)} out.` : ''}</p>`;

/**
 * @param {HTMLElement} container the panel fills it; mounting again on the same element replaces the panel
 * @param {object} options
 *   matchId, accountId   accountId: the player to coach, or null to review the whole match
 *   brawl                whether this is a Street Brawl match
 *   getDossier           () => dossier or a promise of it (core/gather.js)
 *   signal               AbortSignal of the view; stops requests and timers
 */
export async function mountAiPanel(container, { matchId, accountId = null, brawl = false, getDossier, signal }) {
    mounted.get(container)?.abort();
    const life = new AbortController();
    mounted.set(container, life);
    if (signal?.aborted) return;
    signal?.addEventListener('abort', () => life.abort(), { once: true });

    const latestKey = `ai:${matchId}:${accountId ?? 'team'}`;
    let review = null; // { text, provider, model, writtenBy, usage, finishedAt, turns: [{ question, answer }] }
    let source = null; // who writes the next review: { provider, model, key? }
    let run = null; // the request in progress: { controller, text, startedAt }
    let frame = 0;

    await loadStyles('ai');
    if (life.signal.aborted) return;
    render(container, html`<section class="section ai" aria-label="AI review">
        <h2>AI review</h2>
        <div class="ai-main" data-main><div class="skeleton skeleton-line" aria-hidden="true"></div></div>
        <p class="sr-only" role="status" data-say></p>
    </section>`);
    const main = $('[data-main]', container);

    const say = (text) => { $('[data-say]', container).textContent = text; };

    /** Redraws the panel. If the focus was inside, it moves to the given element instead of getting lost. */
    function draw(fragment, focus) {
        const focused = main.contains(document.activeElement);
        render(main, fragment);
        if (focused) $(focus, main)?.focus({ preventScroll: true });
    }

    async function prompt() {
        const [dossier, texts] = await Promise.all([getDossier(), loadAbilities()]);
        const players = dossier.players.map((p) => ({ ...p, focus: Boolean(accountId) && p.accountId === accountId }));
        return buildAnalysisPrompt({ ...dossier, players }, { abilities: texts });
    }

    async function findSource() {
        const own = aiConfig();
        if (own) return own;
        const site = await siteStatus();
        return site.available ? { provider: 'site', model: site.model } : null;
    }

    // ---------- Screens ----------

    function drawSetup() {
        draw(html`<p class="muted">Get a written review of this match: what decided it, what to change next time. It uses your own key from Anthropic, OpenAI, Google or OpenRouter.</p>
            <div class="row row-wrap">${settingsLink(html`${icon('key')}Add your API key`, 'btn')}<span class="muted small">The key stays in this browser.</span></div>`, '[data-settings]');
    }

    function sourceLine() {
        if (source.provider === 'site') return html`<p class="muted small">Written by ${modelLabel(source.model)} at no cost to you. ${settingsLink('Use your own key')} to choose the model and ask follow-up questions.</p>`;
        return html`<p class="muted small">Uses ${modelLabel(source.model)} with your ${PROVIDERS[source.provider].name} key<span data-size></span>. ${settingsLink('Change')}</p>`;
    }

    function drawReady() {
        draw(html`<p class="muted">${accountId ? 'What went well, what cost you, and three things to do next match.' : 'Why the match was won, when it turned, and what the losing team could change.'}</p>
            <div class="stack"><div><button class="btn btn-primary" type="button" data-run>${icon('spark')}Review ${accountId ? 'my' : 'this'} match</button></div>${sourceLine()}</div>`, '[data-run]');
        if (source.provider !== 'site') showSize();
    }

    async function showSize() {
        try {
            const { system, user } = await prompt();
            const tokens = Math.round((system.length + user.length) / CHARS_PER_TOKEN / 1000);
            const target = $('[data-size]', main);
            if (target) target.textContent = `, and sends about ${tokens}k tokens`;
        } catch { /* the match page reports what failed to load */ }
    }

    function drawWorking() {
        draw(html`<div class="ai-bar"><span><span data-phase></span> <span class="mono" data-clock>0:00</span></span><button class="btn" type="button" data-stop>Stop</button></div>
            <div class="ai-text" data-live>${waiting(source.provider === 'site' ? 'This takes up to a minute.' : 'The model thinks before it writes. The first words can take 30 seconds or more.')}</div>`, '[data-stop]');
    }

    const waiting = (text) => html`<p class="muted">${text}</p><div aria-hidden="true"><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-line ai-short"></div></div>`;

    function drawDone(notice = '') {
        draw(html`${notice}<div class="ai-done">
            <div class="ai-review">
                <div class="ai-bar"><span>${modelLabel(review.writtenBy)}, ${timeAgo(review.finishedAt)}</span><button class="btn" type="button" data-copy>Copy</button></div>
                <div class="ai-text">${markdown(review.text)}</div>
                ${note(review.usage)}
                ${source && !(source.provider === 'site' && review.provider === 'site')
                    ? html`<div class="stack"><div><button class="btn" type="button" data-run>Run again</button></div>${sourceLine()}</div>` : ''}
            </div>
            <div class="ai-chat">${chat()}</div>
        </div>`, '[data-copy]');
        if (source?.key) showSize();
    }

    function chat() {
        if (!source?.key) return html`<h3>Follow-up questions</h3><p class="muted small">Asking about this review needs your own API key.</p><div>${settingsLink('Add your API key', 'btn')}</div>`;
        return html`<h3>Ask about this match</h3>
            <div class="ai-thread" data-thread>${thread()}</div>
            <form class="ai-ask" data-form>
                <label class="sr-only" for="ai-question">Your question</label>
                <input class="input" id="ai-question" name="question" maxlength="500" placeholder="Your question" autocomplete="off" enterkeyhint="send">
                <button class="btn" data-ask>Ask</button>
            </form>`;
    }

    function thread() {
        const open = (brawl ? BRAWL_QUESTIONS : QUESTIONS)[accountId ? 'player' : 'team'].filter((q) => !review.turns.some((t) => t.question === q));
        return html`${review.turns.map((turn) => html`<div class="ai-turn"><p class="ai-question">${turn.question}</p>
            ${turn.answer ? html`<div class="ai-text">${markdown(turn.answer)}</div>` : ''}
            ${turn.live ? html`<div class="ai-text" data-live><p class="muted"><span data-phase>Thinking</span> <span class="mono" data-clock>0:00</span></p></div>` : ''}
            ${turn.problem ? html`<div class="ai-problem" ${turn.stopped ? '' : html`role="alert"`}><p>${turn.problem}</p><button class="btn" type="button" data-question="${turn.question}">Ask again</button></div>` : ''}</div>`)}
            ${run ? '' : html`<div class="ai-suggest">${open.map((q) => html`<button class="btn" type="button" data-question="${q}">${q}</button>`)}</div>`}`;
    }

    function drawThread() {
        const box = $('[data-thread]', main);
        const focused = box.contains(document.activeElement);
        render(box, thread());
        // The same button asks and stops, so the focus stays where it is.
        const button = $('[data-form] button', main);
        button.textContent = run ? 'Stop' : 'Ask';
        button.toggleAttribute('data-stop', Boolean(run));
        button.type = run ? 'button' : 'submit';
        // A suggested question disappears once it is asked.
        if (focused) button.focus({ preventScroll: true });
        const again = $('[data-run]', main);
        if (again) again.disabled = Boolean(run);
    }

    const sentence = (error) => (['AiError', 'ApiError'].includes(error?.name) ? error.message : 'Something went wrong. Try again.');

    function errorNotice(error, partial = false) {
        return html`<div class="notice notice-error" role="alert">${icon('alert')}<strong>The review ${partial ? 'did not finish' : 'could not be written'}</strong><p>${sentence(error)}</p>
            <div class="row row-wrap"><button class="btn" type="button" data-run>Try again</button>${FIX_IN_SETTINGS.has(error?.kind) || source?.provider === 'site' ? settingsLink(source?.key ? 'Open settings' : 'Use your own key', 'btn') : ''}</div></div>`;
    }

    /** error is null when the user pressed Stop. */
    function drawUnfinished(error, text, seconds) {
        if (!text && review) return drawDone(error ? errorNotice(error) : '');
        if (!text) return error ? draw(errorNotice(error), '[data-run]') : drawReady();
        draw(html`<div class="ai-bar"><span>${error ? 'Unfinished' : 'Stopped'} <span class="mono">${clock(seconds)}</span></span>${error ? '' : html`<button class="btn" type="button" data-run>Start again</button>`}</div>
            <div class="ai-text">${markdown(text)}</div>
            ${error ? errorNotice(error, true) : note()}
            ${review ? html`<div><button class="btn" type="button" data-earlier>Show the earlier review</button></div>` : ''}`, '[data-run]');
    }

    // ---------- Requests ----------

    const phase = (text) => { const target = $('[data-phase]', main); if (target) target.textContent = text; };

    function paint() {
        frame = 0;
        const target = run?.text && $('[data-live]', main);
        if (target) render(target, markdown(run.text, { partial: true }));
    }

    function onText(text) {
        if (!run.text) phase('Writing');
        run.text = text;
        frame ||= requestAnimationFrame(paint);
    }

    /** Runs one request with a clock and a Stop button; work gets the signal that Stop aborts. */
    async function request(work) {
        const mine = { controller: new AbortController(), text: '', startedAt: Date.now() };
        const seconds = () => (Date.now() - mine.startedAt) / 1000;
        run = mine;
        const timer = setInterval(() => { const target = $('[data-clock]', main); if (target) target.textContent = clock(seconds()); }, 1000);
        life.signal.addEventListener('abort', () => mine.controller.abort(), { once: true });
        work.begin();
        try {
            const result = await work.send(mine.controller.signal);
            if (result.stopReason && result.stopReason !== 'end') throw new AiError(result.stopReason);
            run = null;
            if (!life.signal.aborted) await work.finish(result);
        } catch (error) {
            run = null;
            if (!life.signal.aborted) work.fail(mine.controller.signal.aborted ? null : error, mine.text, seconds());
        } finally {
            clearInterval(timer);
        }
    }

    async function write() {
        if (run) return;
        source = await findSource();
        if (life.signal.aborted || run) return;
        if (!source) return drawSetup();
        const { provider, key, model } = source;
        await request({
            begin() { drawWorking(); phase(provider === 'site' ? 'Writing the review' : 'Collecting the match record'); say('Review started.'); },
            async send(stop) {
                if (provider === 'site') return siteReview({ matchId, accountId, signal: stop });
                const { system, user } = await orAbort(prompt(), stop);
                phase(`Waiting for ${modelLabel(model)}`);
                return streamChat({ provider, key, model, system, messages: [{ role: 'user', content: user }], onText, signal: stop });
            },
            async finish(result) {
                review = { text: result.text, provider, model, writtenBy: result.model ?? model, usage: result.usage ?? null, finishedAt: Date.now(), turns: [] };
                drawDone();
                say('Review finished.');
                await save();
            },
            fail(error, text, seconds) { drawUnfinished(error, text, seconds); if (!error) say('Review stopped.'); }
        });
    }

    async function ask(question) {
        source = await findSource();
        if (run || life.signal.aborted) return;
        if (!source?.key) return drawDone();
        const { provider, key, model } = source;
        const turn = { question, answer: '', live: true };
        const answered = review.turns.filter(isAnswered);
        review.turns = [...review.turns.filter((t) => !t.problem || t.question !== question), turn];
        await request({
            begin() { drawThread(); say('Question sent.'); },
            async send(stop) {
                const { system, user } = await orAbort(prompt(), stop);
                const messages = [
                    { role: 'user', content: user }, { role: 'assistant', content: review.text },
                    ...answered.flatMap((t) => [{ role: 'user', content: `${t.question}\n\n${ANSWER_STYLE}` }, { role: 'assistant', content: t.answer }]),
                    { role: 'user', content: `${question}\n\n${ANSWER_STYLE}` }
                ];
                return streamChat({ provider, key, model, system, messages, onText, signal: stop });
            },
            async finish({ text }) {
                Object.assign(turn, { answer: text, live: false });
                drawThread();
                say('Answer finished.');
                await save();
            },
            fail(error, text) {
                Object.assign(turn, { answer: text, live: false, stopped: !error, problem: error ? sentence(error) : 'Stopped before the answer was complete.' });
                drawThread();
                if (!error) say('Answer stopped.');
            }
        });
    }

    const isAnswered = (turn) => Boolean(turn.answer) && !turn.problem && !turn.live;

    async function save() {
        const key = `${latestKey}:${review.provider}:${review.model}`;
        // Another tab can have written to the same record since this one read it.
        const other = (await store.get(key, { shared: true }))?.data;
        if (other?.finishedAt > review.finishedAt) {
            toast('Not saved: another tab has a newer review of this match.');
            return;
        }
        const turns = review.turns.filter(isAnswered);
        const saved = other?.finishedAt === review.finishedAt ? other.turns : [];
        const added = turns.filter((mine) => !saved.some((t) => t.question === mine.question && t.answer === mine.answer));
        await store.set(key, { ...review, turns: [...saved, ...added] });
        await store.set(latestKey, { key });
    }

    /** The review by the model that would write the next one, else the latest by any model. */
    async function savedReview() {
        const own = aiConfig();
        let saved = own && await store.get(`${latestKey}:${own.provider}:${own.model}`);
        if (!saved) {
            const latest = await store.get(latestKey);
            saved = latest && await store.get(latest.data.key);
        }
        // A copy, because questions asked here are added to it before they have an answer.
        return saved ? { ...saved.data, turns: saved.data.turns.filter(isAnswered) } : null;
    }

    const listen = (type, selector, handler) => on(container, type, selector, handler, { signal: life.signal });
    listen('click', '[data-run]', () => write());
    // Stopping turns the button back into Ask, and the same click would then send what is in the question box.
    listen('click', '[data-stop]', (event) => { event.preventDefault(); run?.controller.abort(); });
    listen('click', '[data-earlier]', () => drawDone());
    listen('click', '[data-copy]', async () => toast(await copyText(review.text) ? 'Review copied' : 'Could not copy the review'));
    listen('click', '[data-question]', (event, button) => ask(button.dataset.question));
    // Filters on the match page change the address without a redraw, so the way back is set on click.
    listen('click', '[data-settings]', (event, link) => { link.href = settingsUrl(); });
    listen('submit', '[data-form]', (event, form) => {
        event.preventDefault();
        const question = form.elements.question.value.trim();
        if (!question || run) return;
        form.elements.question.value = '';
        ask(question);
    });

    review = await savedReview();
    if (life.signal.aborted) return;
    source = aiConfig();
    if (review) drawDone();
    if (source && review) return;
    source = await findSource();
    if (life.signal.aborted || run) return;
    if (review) drawDone();
    else if (source) drawReady();
    else drawSetup();
}
