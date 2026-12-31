/**
 * The match review: a few key moments of one match, each on a card of its own.
 * Code picks the moments, judges them and fills in every number. Claude reads them next to the record of the whole match
 * (record.mjs), chooses which of them to show and writes one short line for each. A line may hold no number, and no name
 * that has nothing to do with its moment.
 */
import { clock, num, pct } from '../public/js/lib/format.js';
import { OBJECTIVE_NAMES } from '../public/js/lib/match.js';
import { numbersOf } from '../public/js/lib/tiers.js';
import { fightsOf, NEAR_M, sceneOf } from './record.mjs';

/** An objective this soon after a death belongs to the same moment. One that falls at once was lost already. */
const SOON_S = 45, AT_ONCE_S = 8;
/** A won fight should lead to an objective within this time, when two more enemies than teammates stay down through these seconds. */
const USE_S = 90, OPEN_S = [0, 10, 20, 30];
const SHOWN = { least: 3, most: 5 };
const OFFERED = 7;

const whole = (n) => num(Math.round(n));
const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const times = (n, word, more = `${word}s`) => `${n} ${n === 1 ? word : more}`;
const span = (seconds) => (seconds >= 120 ? `${Math.floor(seconds / 60)} min` : `${seconds} s`);
const middle = (values) => {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    const half = sorted.length >> 1;
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
const objectivesText = (taken) => {
    const names = [...Map.groupBy(taken, (o) => OBJECTIVE_NAMES[o.kind])];
    return list(names.map(([name, all]) => (all.length > 1 && !name.endsWith('s') ? `${all.length} ${name}s` : name)));
};

const isShort = (own, durationS) => Boolean(own?.past.length) && durationS < 0.5 * middle(own.past.map((m) => m.durationS));

/** The four numbers with letters, each beside the player's usual. */
function gradesOf(p, own, durationS) {
    if (!own) return [];
    const now = numbersOf({ ...p, damage: p.heroDamage, objective: p.objectiveDamage, durationS });
    const then = own.past.map(numbersOf);
    // Souls and damage a minute grow with the length of a match, so a very short one is only compared by KDA.
    const short = isShort(own, durationS);
    return [['kda', 'KDA', (v) => v.toFixed(1)], ['souls', 'Souls a minute', whole], ['damage', 'Hero damage a minute', whole], ['objective', 'Objective damage a minute', whole]]
        .filter(([key]) => own.grades[key] && !(short && key !== 'kda')).map(([key, label, show]) => {
            const usual = middle(then.map((n) => n[key]));
            return { key, label, tier: own.grades[key].tier, value: show(now[key]), usual: show(usual), share: Math.round(Math.min(1, now[key] / (2 * usual || 1)) * 100) };
        });
}

/**
 * Everything worth a card, best first. A death in deathLog also has back: when the player returned. kind: 'good' | 'missed' | 'cost'.
 * big and detail are shown as they are; line is used when Claude's own line cannot be; goal is what to aim for next time.
 * near: the heroes who had a part in it by the record, so a line may name them too.
 */
function findMoments({ match, players, lanes, objectives }, p, own, scene) {
    const found = [];
    const add = (kind, score, at, title, big, detail, line, goal, more = {}) => found.push({ kind, score, at: Math.min(at, match.durationS), title, big, detail, line, goal, heroes: [], item: null, near: [], ...more });
    const bySlot = new Map(players.map((o) => [o.slot, o]));
    const mates = players.filter((o) => o.team === p.team && o !== p);
    const brawl = match.gameMode === 'Street Brawl';
    const down = (team, at) => players.filter((o) => o.team === team && o.deathLog.some((d) => d.at <= at && d.back > at)).length;
    const usualDeaths = own?.past.length >= 5 ? Math.round(middle(own.past.map((m) => m.deaths))) : null;
    const goalDeaths = usualDeaths > 0 && usualDeaths < p.deaths ? `Your usual is ${times(usualDeaths, 'death')}. Get back to it.` : usualDeaths === null && p.deaths > 3 ? `Die at most ${Math.ceil(p.deaths / 2)} times.` : brawl ? 'Stay alive in the next big fight.' : p.deaths > 1 ? `Die at most ${p.deaths < 4 ? 'once' : `${Math.ceil(p.deaths / 2)} times`}.` : 'Stay alive in the next big fight.';
    const known = match.deathLogComplete && Number.isFinite(p.deaths);
    const nearDeaths = (all) => all.flatMap((d) => scene.death(d).heroes), diedIn = (f) => p.deathLog.filter((d) => d.at >= f.from && d.at <= f.to);
    const nearFight = (f) => [...scene.fight(f).heroes, ...nearDeaths(diedIn(f))];

    if (known) {
        const kills = players.filter((o) => o.team !== p.team).flatMap((o) => o.deathLog.filter((d) => d.by === p.slot).map((d) => ({ at: d.at, hero: o }))).sort((a, b) => a.at - b.at);
        // Not the player's doing when the fight was lost already, or when they were back by then.
        const costly = match.objectivesKnown ? p.deathLog.filter((d) => down(p.team, d.at) <= 2)
            .map((d) => ({ d, lost: objectives.filter((o) => o.team !== p.team && o.at - d.at >= AT_ONCE_S && o.at - d.at <= SOON_S && o.at <= d.back - 5 && down(p.team, o.at) <= 2) })).filter((c) => c.lost.length).sort((a, b) => b.lost.length - a.lost.length || b.d.at - a.d.at).slice(0, 2) : [];
        for (const { d, lost } of costly) {
            const by = d.by !== p.slot && bySlot.get(d.by);
            add('cost', 30 + 15 * lost.length, d.at, 'A costly death', `${times(lost.length, 'objective')} lost`, `${objectivesText(lost)} fell within ${lost.at(-1).at - d.at} seconds of your death${by ? ` to ${by.hero}` : ''}.`,
                'That death came at a bad time for your base.', goalDeaths, { heroes: by ? [by.heroId] : [], near: nearDeaths([d]) });
        }
        for (const f of fightsOf(players)) {
            const [us, them] = [f.lost[p.team], f.lost[1 - p.team]];
            const mine = kills.filter((k) => k.at >= f.from && k.at <= f.to);
            const died = diedIn(f).length > 0;
            const score = `Your team lost ${us}, the enemy team lost ${them}.`;
            const taken = match.objectivesKnown ? objectives.filter((o) => o.team === p.team && o.at >= f.to && o.at - f.to <= USE_S) : [];
            // What the player's own team lost in the fight or just as soon after it. The card says so too.
            const gone = objectives.filter((o) => o.team !== p.team && o.at >= f.from && o.at - f.to <= USE_S), hit = gone.some((o) => /Patron/.test(OBJECTIVE_NAMES[o.kind])) ? Infinity : gone.length;
            if (!died && hit <= Math.max(0, taken.length - 1) && them > us && (mine.length > 1 || (mine.length && them - us > 1))) {
                add('good', 25 + 12 * mine.length + 5 * (them - us) + 8 * taken.length, f.to, 'A fight your team won', times(mine.length, 'kill'), `${score}${taken.length ? ` ${objectivesText(taken)} followed.` : ''}${hit ? ` The enemy team took ${objectivesText(gone)}.` : ''}`, 'You showed up when the fight started.', taken.length ? 'Do it again: win the fight, then take the objective.' : 'After a won fight, take the nearest objective.', { heroes: [...new Set(mine.map((k) => k.hero.heroId))], near: nearFight(f) });
            } else if (!died && !hit && them > us && match.objectivesKnown && !taken.length && f.from > 600 && match.durationS - f.to > USE_S && OPEN_S.every((after) => down(1 - p.team, f.to + after) - down(p.team, f.to + after) > 1)) {
                add('missed', 25 + 8 * (them - us), f.to, 'An open map', 'No objective', `${score} You were alive, and your team took nothing in the next ${USE_S} seconds.`, 'The map was open after that fight.', 'After a won fight, take the nearest objective.', { near: nearFight(f) });
            } else if (died && p.deaths > 1 && us - them > 1 && !costly.some(({ d }) => d.at >= f.from && d.at <= f.to)) {
                add('cost', 15 + 7 * (us - them), f.to, 'A lost fight', `${us} players lost`, `${score} You were one of them.`, 'That fight went the wrong way.', goalDeaths, { near: nearFight(f) });
            }
        }
        const [killer] = [...Map.groupBy(p.deathLog.filter((d) => bySlot.has(d.by) && d.by !== p.slot), (d) => d.by)].sort((a, b) => b[1].length - a[1].length);
        if (killer?.[1].length > 2) {
            const [slot, all] = killer, { hero, heroId } = bySlot.get(slot);
            add('cost', 20 + 12 * all.length, all[0].at, `${hero} had your number`, times(all.length, 'death'), `${all.length} of your ${p.deaths} deaths were to ${hero}: ${all.slice(0, 5).map((d) => clock(d.at)).join(', ')}${all.length > 5 ? ' and more' : ''}.`,
                `Keep an eye on ${hero} next time.`, `Die to ${hero} at most ${Math.floor(all.length / 2) === 1 ? 'once' : `${Math.floor(all.length / 2)} times`}.`, { heroes: [heroId], near: nearDeaths(all) });
        }
        const alone = p.deathLog.filter((d) => scene.death(d).alone);
        if (alone.length > 1 && alone.length * 3 >= p.deaths) {
            const less = Math.floor(alone.length / 2);
            add('cost', 20 + 10 * alone.length, alone[0].at, 'Caught alone', times(alone.length, 'death'), `No living teammate was within ${NEAR_M} metres, but at least two enemies were: ${alone.slice(0, 5).map((d) => clock(d.at)).join(', ')}${alone.length > 5 ? ' and more' : ''}.`,
                'You were on your own there.', `Get caught alone at most ${less === 1 ? 'once' : `${less} times`}.`, { near: nearDeaths(alone) });
        }
        const bursts = p.deathLog.map((d, i) => p.deathLog.slice(i).filter((o) => o.at - d.at <= 300)).filter((run) => run.length > 2 && !(killer?.[1].length > 2 && run.every((d) => d.by === killer[0]))).sort((a, b) => b.length - a.length);
        if (bursts.length) add('cost', 18 + 10 * bursts[0].length, bursts[0][0].at, 'A rough patch', `${bursts[0].length} deaths`, `All between ${clock(bursts[0][0].at)} and ${clock(bursts[0].at(-1).at)}.`, 'A few deaths came close together here.', goalDeaths, { near: nearDeaths(bursts[0]) });

        const marks = [0, ...p.deathLog.map((d) => d.at), match.durationS];
        const lives = marks.slice(1).map((to, i) => ({ from: marks[i], to, length: to - marks[i] })).sort((a, b) => b.length - a.length);
        if (p.deaths === 0) add('good', 120, match.durationS, 'Never caught', '0 deaths', `You stayed alive for all ${clock(match.durationS)}.`, 'Nobody got you all match.', 'Stay under your usual deaths again.');
        else if (lives[0].length < 300 && kills.length) add('good', 1, kills[0].at, 'You got one back', times(kills.length, 'kill'), `The first was ${kills[0].hero.hero} at ${clock(kills[0].at)}.`, 'You landed your punches too.', 'Get a kill with a teammate beside you.', { heroes: [kills[0].hero.heroId] });
        else add('good', lives[0].length >= 600 ? 20 + lives[0].length / 30 : 1, lives[0].to, 'Your longest life', `${span(lives[0].length)} alive`, `You did not die between ${clock(lives[0].from)} and ${clock(lives[0].to)}.`, 'You looked after yourself well here.', 'Try to beat this stretch.');
    }
    const lane = brawl ? null : lanes.find((l) => l.lead !== null && l.slots.some((slots) => slots.includes(p.slot)));
    const lead = lane && (p.team === 0 ? lane.lead : -lane.lead);
    if (Math.abs(lead) >= 1000) {
        const others = (team) => lane.slots[team].filter((s) => s !== p.slot).map((s) => bySlot.get(s));
        const against = others(1 - p.team), heroes = against.map((o) => o.heroId);
        const side = `Your side of ${lane.name}${others(p.team).length ? `, with ${list(others(p.team).map((o) => o.hero))},` : ''}`;
        if (against.length) {
            if (lead > 0) add('good', 20 + lead / 150, lane.at, 'You won your lane', `+${whole(lead)} souls`, `${side} was ahead of ${list(against.map((o) => o.hero))} at ${clock(lane.at)}.`, 'A strong start.', 'Be ahead in lane again.', { heroes });
            else add('cost', 15 - lead / 180, lane.at, 'A hard lane', `${whole(-lead)} souls behind`, `${side} was behind ${list(against.map((o) => o.hero))} at ${clock(lane.at)}.`, 'The lane was hard work.', 'Stay within 1,000 souls in lane.', { heroes });
        }
    }
    const samples = brawl ? [] : p.samples.filter(([at, souls]) => Number.isFinite(at) && Number.isFinite(souls));
    const average = Number.isFinite(p.souls) ? p.souls / (match.durationS / 60) : NaN;
    const slow = samples.slice(1).map(([at, souls], i) => ({ from: samples[i][0], to: at, away: p.deathLog.reduce((sum, d) => sum + Math.max(0, Math.min(at, d.back) - Math.max(samples[i][0], d.at)), 0), rate: (souls - samples[i][1]) / ((at - samples[i][0]) / 60) })).filter((s) => s.from >= 360 && s.to - s.from >= 120 && s.away <= 0.15 * (s.to - s.from)).sort((a, b) => a.rate - b.rate)[0];
    // Souls come faster late in a match, so compare with what this match had brought until then.
    const before = slow && samples.find(([at]) => at === slow.from);
    const aim = before ? before[1] / (slow.from / 60) : NaN;
    if (slow && known && slow.rate < aim * 0.5) {
        add('missed', 20 + 40 * (1 - slow.rate / aim), slow.from, 'Your souls slowed down', `${whole(slow.rate)} a minute`, `From ${clock(slow.from)} to ${clock(slow.to)}. Until then you made ${whole(aim)}.`, 'Your souls came in slowly here.', `Make ${whole(aim)} souls a minute from ${clock(slow.from)} to ${clock(slow.to)}.`);
    }
    const first = (o) => o.items.filter((i) => i.tier === 4).sort((a, b) => a.at - b.at)[0];
    const theirs = mates.map(first).filter(Boolean).map((i) => i.at);
    if (!brawl && first(p) && theirs.length > 2) {
        const mine = first(p), typical = middle(theirs), more = { item: mine.id };
        if (mine.at - typical >= 300 && match.durationS - mine.at > 120) add('missed', 25 + (mine.at - typical) / 20, mine.at, 'A late big item', clock(mine.at), `${mine.name} was your first tier 4 item. Your teammates got theirs around ${clock(Math.round(typical))}.`, 'Your first big item took a while.', `First tier 4 item by ${clock(Math.ceil(typical / 60) * 60)}.`, more);
        else if (mine.at < Math.min(...theirs)) add('good', 25 + (typical - mine.at) / 20, mine.at, 'First to a big item', clock(mine.at), `${mine.name} was the first tier 4 item on your team.`, 'You got strong early.', 'Be first to a big item again.', more);
    }
    const grades = gradesOf(p, own, match.durationS);
    const low = grades.filter((g) => g.key !== 'kda' && ['C', 'D'].includes(g.tier)).sort((a, b) => a.share - b.share)[0];
    if (low) add('missed', low.tier === 'D' ? 45 : 28, match.durationS, 'Below your usual', low.value, `${low.label}. Your usual on ${p.hero} is ${low.usual}.`, 'This was quieter than your usual game.', `${low.label}: get closer to ${low.usual}.`);
    const best = grades.find((g) => ['S', 'A'].includes(g.tier));
    if (best) add('good', best.tier === 'S' ? 35 : 22, match.durationS, 'Above your usual', best.value, `${best.label}. Your usual on ${p.hero} is ${best.usual}.`, 'That is above your usual game.', `Beat ${best.usual} again.`);
    if (p.killParticipation >= 0.6 && p.killParticipation <= 1) add('good', 15 + 30 * p.killParticipation, match.durationS, 'In on the kills', pct(p.killParticipation, 0), 'You had a part in this share of your team’s kills.', 'Your team could count on you.', 'Stay close to your team again.');
    return found.sort((a, b) => b.score - a.score);
}

/** At most seven, with room for every kind, and always one that went well. */
function offer(moments) {
    const kept = [];
    const limits = { good: 3, cost: 3, missed: 2 };
    for (const kind of Object.keys(limits)) kept.push(...moments.filter((m) => m.kind === kind).filter((m, i) => i === 0 || m.score > 10).slice(0, limits[kind]));
    return kept.sort((a, b) => b.score - a.score).slice(0, OFFERED).sort((a, b) => a.at - b.at);
}

/**
 * @param scene who was where (record.mjs)
 * @param record the match in sections (record.mjs)
 * @returns what Claude may choose from, and everything the cards need
 */
export function reviewFacts(dossier, { own = null, abilities, scene, record = [] }) {
    const { match, players } = dossier;
    const p = players.find((o) => o.focus);
    const compared = own && Object.values(own.grades).some(Boolean) ? own : null;
    const moments = offer(findMoments(dossier, p, compared, scene ?? sceneOf(players, p, null, false)))
        .map((m) => ({ ...m, near: [...new Set(m.near.map((o) => o.hero))] }));
    if (!moments.length) return null;
    const described = (o) => [...new Map(o.abilities.map((a) => [a.id, a.name]))].filter(([id, name]) => name && abilities.get(id)).map(([id, name]) => ({ id, name, text: abilities.get(id) }));
    const notes = players.filter((o) => o.abandonedAt).map((o) => `${o === p ? 'You' : `${o.hero} on ${o.team === p.team ? 'your' : 'the enemy'} team`} left at ${clock(o.abandonedAt)}.`);
    if (isShort(compared, match.durationS)) notes.push('A short match, so only KDA is compared with your usual.');
    const enemies = new Set(moments.filter((m) => m.kind === 'cost').flatMap((m) => m.heroes));
    return {
        hero: p.hero, moments, record, abilities: described(p),
        enemies: players.filter((o) => o.team !== p.team && enemies.has(o.heroId)).slice(0, 2).map((o) => ({ hero: o.hero, abilities: described(o) })),
        summary: { won: p.won, durationS: match.durationS, kda: [p.kills, p.deaths, p.assists].every(Number.isFinite) ? [p.kills, p.deaths, p.assists].join('/') : null, notes, grades: gradesOf(p, compared, match.durationS) },
        brawl: match.gameMode === 'Street Brawl'
    };
}

/** The tip is about what cost the most, or in a match without that, about what went well. */
function answerable(moments) {
    const bad = moments.filter((m) => m.kind !== 'good');
    return (bad.length ? bad : moments).toSorted((a, b) => b.score - a.score).slice(0, 2);
}

/* ---------- Asking ---------- */

const SYSTEM = `You are the coach on a Deadlock statistics site. Deadlock is Valve's hero shooter with lanes, souls, items and objectives. A player taps through a few cards about one finished match. Each card already shows its title, its number and its detail. You also get the record of the whole match, which the player does not see. You choose the cards and say one line on each, like a warm, dry-witted friend who has read the record closely.

Rules for every line:
- One sentence, at most 15 words. The tip may take 25.
- Never write a number, a time or a count, not even as a word. The card shows them.
- Do not repeat the card. Add what the record shows about that moment and the card leaves out: where it was, who was near, what the match looked like then, what had just been bought or lost. If the record adds nothing, add the feeling or a nudge.
- Say only what the card or the record supports. The record says what happened, never why: no plans, causes or excuses, and nothing about what teammates did wrong. Nobody near means only that, not that someone was late or left the player.
- What the record marks with ? or lists as not recorded is unknown. Do not write about it.
- Name only heroes, items and abilities that the card or its "may name" list has. In the tip you may also name the player's abilities and those of the listed enemies, as their descriptions say.
- Kind and honest. No blame, no mockery, no empty praise. After a loss, no fake cheer.
- Call heroes by name, never he or she.
- Plain coach talk beats wit. At most one light joke in a review, and none on a costly card or after a loss. No image of open doors, bills, fashion or personal grudges, and no stock lines such as "kept finding you", "extra respect", "recurring problem", "the good stuff" or "hurt beyond the respawn".
- A long life only means the player did not die. Do not call it a good, calm or careful start.
- When someone left, you may say so. Do not say what that did to the match, or what lost or won it.
- B is an ordinary match for this player: never praise it and never call it weak, low or behind. Only C and D are weaker parts; say plainly which.
- Tip abilities: one that pulls enemies closer or holds the player in place is no way to escape.
- Vary your words. Do not write that something "deserves a plan", and no lines about respawning.
- Plain words. No exclamation marks in a row, no emoji, no quotes.`;

/** The record as Claude reads it. Sections with the lowest keep go first when there is less room. */
function recordText(record, least) {
    const kept = record.filter((s) => s.keep >= least);
    return kept.length ? `<match_record>
Written by code from the match data. Times are minutes:seconds and belong to the same moments as the times on the cards. ? was not recorded. Places and distances come from positions recorded about once a second, so they are close, not exact.

${kept.map((s) => `${s.name}\n${s.text}`).join('\n\n')}
</match_record>

` : '';
}

/** @param least sections of the record below this are left out, to fit a limit */
export function reviewRequest({ hero, moments, record, abilities, enemies, summary, brawl }, least = 0) {
    const kinds = { good: 'WELL PLAYED', missed: 'MISSED CHANCE', cost: 'COSTLY' };
    const tell = (all) => all.map((a) => `- ${a.name}: ${a.text}`).join('\n');
    const names = (m) => m.near.filter((name) => name !== hero && !`${m.title} ${m.detail}`.includes(name));
    const content = `${recordText(record, least)}The player was ${hero} and ${summary.won ? 'won' : 'lost'}.${brawl ? ' It was Street Brawl, a mode of short rounds without lanes.' : ''}
${summary.grades.length ? `Against the player's own last matches on ${hero} (S among their best, B usual, D among their weakest): ${summary.grades.map((g) => `${g.label} ${g.tier} (${g.tier === 'B' ? 'their usual' : `${g.value}, usual ${g.usual}`})`).join(', ')}.` : `There are too few earlier matches on ${hero} to compare with.`}${summary.notes.length ? `\n${summary.notes.join(' ')} The site shows this too. Take it into account, also when a player left.` : ''}

Cards to choose from, in time order:
${moments.map((m, i) => `${i + 1}. [${kinds[m.kind]}]${m.at < summary.durationS ? ` ${clock(m.at)}.` : ''} ${m.title}. ${m.big}. ${m.detail}${names(m).length ? ` (may name: ${names(m).join(', ')})` : ''}`).join('\n')}

The tip answers one of these cards, and its goal is shown below your line:
${answerable(moments).map((m) => `${moments.indexOf(m) + 1}. ${m.goal}`).join('\n')}

Abilities of ${hero}, the player:
${tell(abilities) || '- not known'}
${enemies.map((e) => `Abilities of ${e.hero}, an enemy:\n${tell(e.abilities)}`).join('\n')}

Answer with:
- verdict: what kind of match this was for the player, from the whole record. It must fit the letters.
- moments: ${Math.min(SHOWN.least, moments.length)} to ${SHOWN.most} cards that together tell the match, at least one WELL PLAYED. No two cards that say the same.
- tip: one thing to try in the next match. "answers" is the card it answers. Show that card too. Your line must help to reach its goal. It must be something this player can do, in a situation that the record shows and they can recognise. If one of the player's abilities really helps by its description, put it in "ability" and name it, otherwise "none".`;
    const ids = moments.map((_, i) => i + 1);
    const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
    const text = { type: 'string' }, id = { type: 'integer', enum: ids };
    return {
        system: SYSTEM, messages: [{ role: 'user', content }],
        format: { type: 'json_schema', schema: object({ verdict: text, moments: { type: 'array', items: object({ id, line: text }) }, tip: object({ answers: { type: 'integer', enum: answerable(moments).map((m) => moments.indexOf(m) + 1) }, ability: { type: 'string', enum: ['none', ...abilities.map((a) => a.name)] }, line: text }) }) }
    };
}

/* ---------- Checking ---------- */

const NUMBER = /\d|\b(?:two|twice|three|thrice|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|half|double|triple|hundred|thousand)\b/i;
const OUTSIDE = /\b(?:wards?|warding|voice|mic)\b/i;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Why a line cannot be shown, or null. allowed: text whose names may be used; names: every name of the game, longest first. */
export function problem(line, allowed, names, longest = 150) {
    if (typeof line !== 'string' || !line.trim() || line.length > longest || /[<>[\]`#|*_\n]|https?:|www\./i.test(line)) return 'form';
    if (OUTSIDE.test(line)) return 'not in the match';
    let rest = line;
    for (const name of names) {
        const pattern = new RegExp(`(?<![\\p{L}])${escape(name)}(?![\\p{L}])`, 'gu');
        if (!pattern.test(rest)) continue;
        rest = rest.replace(pattern, ' ');
        if (!allowed.includes(name)) return `name ${name}`;
    }
    // Seven is also a hero.
    return NUMBER.test(rest) ? 'number' : null;
}

/** The text whose names a line about this moment may use. */
const namesOf = (m) => `${m.title} ${m.detail} ${m.near.join(', ')}`;

/** The finished review for the page. review is null when there is no usable tip or verdict; dropped says what was replaced. */
export function readReview(answer, facts, names) {
    let value;
    try { value = JSON.parse(answer); } catch { return { review: null, dropped: ['not JSON'] }; }
    const { hero, moments, abilities, enemies, summary } = facts;
    const dropped = [];
    const usable = (line, allowed, longest) => {
        const found = problem(line, allowed, names, longest);
        if (found) dropped.push(`${line} [${found}]`);
        return !found;
    };
    if (!Array.isArray(value?.moments) || !value.tip) return { review: null, dropped: ['wrong shape'] };
    const all = [hero, ...summary.notes, ...moments.map(namesOf)].join(' ');
    const answered = moments[value.tip.answers - 1];
    const known = [all, ...abilities.map((a) => a.name), ...enemies.flatMap((e) => [e.hero, ...e.abilities.map((a) => a.name)])].join(' ');
    if (!answerable(moments).includes(answered) || !usable(value.verdict, all) || !usable(value.tip.line, known, 220)) return { review: null, dropped };

    const lines = new Map();
    lines.set(answered, value.moments.find((row) => moments[row?.id - 1] === answered)?.line);
    for (const row of value.moments) if (moments[row?.id - 1] && !lines.has(moments[row.id - 1])) lines.set(moments[row.id - 1], row.line);
    let chosen = [...lines.keys()].slice(0, SHOWN.most);
    const byScore = [...moments].sort((a, b) => b.score - a.score);
    if (!chosen.some((m) => m.kind === 'good')) {
        const good = byScore.find((m) => m.kind === 'good');
        if (good) chosen = [...chosen.slice(0, SHOWN.most - 1), good];
    }
    for (const m of byScore) if (chosen.length < SHOWN.least && !chosen.includes(m)) chosen.push(m);
    const ability = abilities.find((a) => a.name === value.tip.ability);
    return {
        dropped,
        review: {
            verdict: value.verdict.trim(), ...summary,
            moments: chosen.sort((a, b) => a.at - b.at).map((m) => ({
                kind: m.kind, at: m.at, title: m.title, big: m.big, detail: m.detail, heroes: m.heroes, item: m.item,
                line: lines.get(m) && usable(lines.get(m), `${hero} ${namesOf(m)}`) ? lines.get(m).trim() : m.line
            })),
            tip: { line: value.tip.line.trim(), ability: ability?.id ?? null, goal: answered.goal }
        }
    };
}
