/** Settings: the user's AI key and model, and what is stored on this device. */
import { $, html, loadStyles, on, render, toast } from '../core/ui.js';
import { savedPlayers } from '../core/players.js';
import { store } from '../core/store.js';
import { plural } from '../lib/format.js';
import { modelLabel } from '../ai/claude.js';
import { aiConfig, removeKey, saveAiConfig, setModel } from '../ai/keys.js';
import { checkKey, cleanKey, defaultModel, listModels, ownerOfKey, PROVIDERS } from '../ai/providers.js';
import { siteStatus } from '../ai/site.js';

export const title = 'Settings';

/** Only routes of this app: a shared link must not be able to send people elsewhere. */
export function safeBack(value) {
    return /^#\/[\w\-./?=&%,:]*$/.test(value ?? '') && !value.startsWith('#//') ? value : '';
}

const MODEL_ID = /^[\w.:/~@-]{2,120}$/;
const OTHER = 'other';
const reason = (error) => (error?.name === 'AiError' ? error.message : 'Something went wrong. Try again.');

const maker = (m) => m.id.replace(/^~/, '').split('/')[0];

function modelOptions(provider, models, selected) {
    const option = (m) => html`<option value="${m.id}" ${m.id === selected ? html`selected` : ''}>${m.name === m.id ? modelLabel(m.id) : m.name}</option>`;
    const known = models.some((m) => m.id === selected) ? models : [{ id: selected, name: selected }, ...models];
    const other = html`<option value="${OTHER}">Another model</option>`;
    if (provider !== 'openrouter') return [known.map(option), other];
    // Hundreds of models: grouped by maker, makers in alphabetical order.
    const makers = [...new Set(known.map(maker))].sort();
    return [makers.map((name) => html`<optgroup label="${name}">${known.filter((m) => maker(m) === name).map(option)}</optgroup>`), other];
}

export async function mount(root, { query, signal }) {
    await loadStyles('settings');
    if (signal.aborted) return;
    const back = safeBack(query.get('back'));
    let models = [];

    render(root, html`<div class="page-head"><h1>Settings</h1></div>
        <section class="section settings" aria-labelledby="ai-heading">
            <div class="settings-intro">
                <h2 id="ai-heading">AI match reviews</h2>
                <p class="muted" data-intro>Reviews are written by an AI provider of your choice, with your own key. Your browser sends the match record and the key straight to that provider, and the provider bills you for it.</p>
            </div>
            <div class="settings-body">
                <p class="settings-status" role="status" data-status></p>
                <div data-current></div>
                <div data-form-area></div>
            </div>
        </section>
        <section class="section settings" aria-labelledby="data-heading">
            <div class="settings-intro"><h2 id="data-heading">Data on this device</h2></div>
            <div class="settings-body">
                <p>${savedPlayers().length ? `${plural(savedPlayers().length, 'player')} saved.` : 'No players saved yet.'} Players, downloaded matches and finished reviews are kept in this browser. There is no account.</p>
                <div class="row row-wrap"><button class="btn" type="button" data-clear>Clear downloaded data</button><button class="btn" type="button" data-clear-reviews>Delete AI reviews</button></div>
                <p class="muted small">Saved players stay either way. Clearing downloaded data keeps your AI reviews, because a new one costs money.</p>
                <p class="muted small">Data from <a href="https://deadlock-api.com" target="_blank" rel="noopener noreferrer">deadlock-api.com</a>. Not affiliated with Valve.</p>
            </div>
        </section>`);

    const current = $('[data-current]', root);
    const formArea = $('[data-form-area]', root);

    function tell(text, tone = '') {
        const status = $('[data-status]', root);
        status.dataset.tone = tone;
        status.textContent = text;
    }

    function drawCurrent() {
        const config = aiConfig();
        if (!config) { render(current, ''); return; }
        const { name } = PROVIDERS[config.provider];
        render(current, html`<div class="card">
            <div class="settings-key"><div class="stack-tight"><strong>${name} key is set</strong><span class="muted small">${config.remembered ? 'Saved in this browser until you remove it.' : 'Forgotten when you close this tab.'}</span></div>
                <button class="btn" type="button" data-remove>Remove key</button></div>
            <label class="field"><span>Model</span>
                <select class="select" data-model>${modelOptions(config.provider, models, config.model)}</select></label>
            ${models.length ? '' : html`<div data-reload-area hidden><button class="btn" type="button" data-reload>Load the models again</button></div>`}
            <form class="settings-other" data-other hidden>
                <label class="field"><span>Model id</span><input class="input" name="model" maxlength="120" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
                <button class="btn">Use model</button>
            </form>
            ${back ? html`<div><a class="btn btn-primary" href="${back}">Back to the match</a></div>` : ''}
        </div>`);
    }

    function drawForm() {
        const config = aiConfig();
        const chosen = config?.provider ?? 'anthropic';
        const form = html`<form class="settings-form" data-form novalidate>
            <fieldset class="settings-providers"><legend>Provider</legend>${Object.entries(PROVIDERS).map(([id, p]) => html`<label class="settings-provider"><input type="radio" name="provider" value="${id}" ${id === chosen ? html`checked` : ''}><span><strong>${p.name}</strong><small>${p.makes}</small></span></label>`)}</fieldset>
            <div class="field">
                <label for="ai-key" data-key-label></label>
                <div class="settings-secret"><input class="input" id="ai-key" name="key" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="ai-key-error ai-key-help"><button class="btn" type="button" data-show aria-pressed="false">Show</button></div>
                <p class="settings-error" id="ai-key-error" role="alert"></p>
                <small id="ai-key-help"><a href="" target="_blank" rel="noopener noreferrer" data-key-link></a></small>
            </div>
            <div class="stack-tight">
                <label class="check"><input type="checkbox" name="remember" ${config?.remembered ? html`checked` : ''}>Remember on this device</label>
                <small class="muted">The key is then stored unencrypted in this browser until you remove it; without this it is forgotten when you close the tab.</small>
            </div>
            <div><button class="btn ${config ? '' : 'btn-primary'}" data-save>Save and check</button></div>
        </form>`;
        render(formArea, config ? html`<details class="settings-replace"><summary>Use a different key or provider</summary>${form}</details>` : form);
        nameProvider();
    }

    function nameProvider() {
        const { name, keyUrl } = PROVIDERS[$('[name=provider]:checked', formArea).value];
        $('[data-key-label]', formArea).textContent = `${name} API key`;
        const link = $('[data-key-link]', formArea);
        link.href = keyUrl;
        link.textContent = `Get a key from ${name}`;
    }

    const offerReload = (show) => $('[data-reload-area]', current)?.toggleAttribute('hidden', !show);

    /** Fills the model list for the saved key. Resolves true when it worked. */
    async function loadModels() {
        const config = aiConfig();
        if (!config) return false;
        offerReload(false);
        let problem = null;
        let found = [];
        try { found = await listModels(config.provider, config.key, { signal }); } catch (error) { problem = error; }
        // The key can have been removed or replaced in the meantime.
        if (signal.aborted || aiConfig()?.key !== config.key) return false;
        if (problem) {
            tell(`The list of models did not load. ${reason(problem)}`, 'bad');
            offerReload(true);
            return false;
        }
        models = found;
        const select = $('[data-model]', current);
        if (select.value !== OTHER) render(select, modelOptions(config.provider, models, aiConfig().model));
        return true;
    }

    async function save(form) {
        const { provider: { value: provider }, remember: { checked: remember }, key: field } = form.elements;
        const { name } = PROVIDERS[provider];
        const key = cleanKey(field.value);
        const owner = ownerOfKey(key);
        const refuse = (text) => {
            $('#ai-key-error', form).textContent = text;
            field.setAttribute('aria-invalid', String(Boolean(text)));
            if (text) field.focus();
        };
        tell('');
        refuse('');
        if (!key) return refuse(field.value.trim() ? 'That does not look like an API key. Copy it again from the provider.' : `Paste your ${name} key first.`);
        // Stops a key before it reaches a company it does not belong to.
        if (owner && owner !== provider) return refuse(`That is a key for ${PROVIDERS[owner].name}, not ${name}. Choose ${PROVIDERS[owner].name} above. Nothing was sent.`);

        const button = $('[data-save]', form);
        button.disabled = true;
        button.textContent = 'Checking';
        let problem = null;
        let found = [];
        try { found = await checkKey(provider, key, { signal }); } catch (error) { problem = error; }
        if (signal.aborted) return;
        button.disabled = false;
        button.textContent = 'Save and check';
        if (['key', 'expired'].includes(problem?.kind)) return refuse(problem.message);

        const before = aiConfig();
        const model = before?.provider === provider ? before.model : defaultModel(provider, found);
        models = found;
        saveAiConfig({ provider, key, model }, remember);
        drawCurrent();
        drawForm();
        offerReload(true);
        if (problem) tell(`Key saved, but there is a problem. ${reason(problem)}`, 'bad');
        else if (found.some((m) => m.id === model)) tell(`${name} accepted the key. ${plural(found.length, 'model')} to choose from.`, 'good');
        else tell(`${name} accepted the key. ${modelLabel(model)} is not in its list of models, so pick another one if a review fails.`, 'good');
        (back ? $('a.btn-primary', current) : $('[data-model]', current)).focus({ preventScroll: true });
    }

    on(root, 'submit', '[data-form]', (event, form) => { event.preventDefault(); save(form); });
    on(root, 'change', '[name=provider]', () => { nameProvider(); $('#ai-key-error', formArea).textContent = ''; });
    on(root, 'click', '[data-show]', (event, button) => {
        const field = $('#ai-key', formArea);
        const show = field.type === 'password';
        field.type = show ? 'text' : 'password';
        button.textContent = show ? 'Hide' : 'Show';
        button.setAttribute('aria-pressed', String(show));
    });
    on(root, 'click', '[data-reload]', async () => {
        tell('');
        if (!await loadModels()) return;
        tell(`${plural(models.length, 'model')} to choose from.`, 'good');
        $('[data-model]', current).focus({ preventScroll: true });
    });
    on(root, 'click', '[data-remove]', () => {
        removeKey();
        models = [];
        drawCurrent();
        drawForm();
        tell('Key removed from this browser. To cancel it for good, delete it at the provider too.');
        $('[name=provider]:checked', formArea).focus({ preventScroll: true });
    });
    on(root, 'click', '[data-clear]', async () => { await store.clear(); toast('Downloaded data cleared'); });
    on(root, 'click', '[data-clear-reviews]', async () => { await store.clearReviews(); toast('AI reviews deleted'); });
    on(root, 'change', '[data-model]', (event, select) => {
        const other = $('[data-other]', current);
        other.hidden = select.value !== OTHER;
        if (select.value === OTHER) { $('input', other).focus(); return; }
        setModel(select.value);
        tell(`Reviews now use ${modelLabel(select.value)}.`, 'good');
    });
    on(root, 'submit', '[data-other]', (event, form) => {
        event.preventDefault();
        const model = form.elements.model.value.trim();
        if (!MODEL_ID.test(model)) { tell('That does not look like a model id.', 'bad'); return; }
        setModel(model);
        drawCurrent();
        tell(`Reviews now use ${modelLabel(model)}. It is checked when you ask for a review.`, 'good');
        $('[data-model]', current).focus({ preventScroll: true });
    });

    drawCurrent();
    drawForm();
    loadModels();
    const site = await siteStatus();
    if (signal.aborted || !site.available) return;
    $('[data-intro]', root).textContent = `Reviews work here without a key: this site pays for them and uses ${modelLabel(site.model)}. With your own key you can also ask follow-up questions and choose the model. Your browser then sends the match record and the key straight to that provider, and the provider bills you.`;
}
