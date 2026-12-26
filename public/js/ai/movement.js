/** Select bounded, numerical evidence for the coach. Raw paths and coordinates stay local. */
import { clock } from '../lib/format.js';

const MAX_INTERVALS = 24;
const MAX_DEATHS = 12;
const value = (n, unit) => Number.isFinite(n) ? `${n} ${unit}` : '';

function checkpoint(row) {
    const changes = [
        value(row.souls, 'net souls'), value(row.perMinute, 'net souls/min'),
        value(row.creeps, 'creeps'), value(row.neutrals, 'neutrals'),
        Number.isFinite(row.loggedKills) ? `${row.loggedKills} credited kills (checkpoint counter changed by ${row.kills})` : value(row.kills, 'kills'),
        Number.isFinite(row.loggedDeaths) ? `${row.loggedDeaths} logged deaths (checkpoint counter changed by ${row.deaths})` : value(row.deaths, 'deaths'),
        value(row.assists, 'assists'),
        value(row.heroDamage, 'hero damage'), value(row.objectiveDamage, 'objective damage'),
        value(row.damageTaken, 'damage taken'), value(row.healing, 'healing')
    ].filter(Boolean);
    return changes.length ? `${clock(row.from)}–${clock(row.to)} ${changes.join(', ')}` : '';
}

function nearby(group, label) {
    if (!group?.known) return '';
    return `${label} within 25 m ${group.near} of ${group.known} tracked (${group.total} total)`;
}

function snapshot(player, death) {
    const details = [
        Number.isFinite(death.health) ? `${death.health}% last live health` : '',
        death.combat, death.movement ? `movement ${death.movement}` : '',
        value(death.travel, 'm travelled'), nearby(death.allies, 'allies'), nearby(death.enemies, 'enemies')
    ].filter(Boolean);
    return `${clock(death.at)} ${player.hero} died, ${details.join(', ')}`;
}

/** Individual reviews use that player's deaths. In team reviews include at most one per hero. */
export function movementEvidence(players) {
    const focus = players.find((p) => p.focus);
    const lines = [];
    const changes = (focus?.trajectory?.intervals ?? []).map(checkpoint).filter(Boolean).slice(-MAX_INTERVALS);
    if (changes.length) lines.push(`## ${focus.hero} changes between recorded checkpoints`,
        'Counters can differ from the final scoreboard. Use these changes for trends, the scoreboard for final totals and the credited death log for attribution. Do not infer additional kills or deaths.', ...changes);
    const deaths = (focus ? [focus] : players).flatMap((p) => (p.trajectory?.deaths ?? [])
        .filter((d) => Number.isInteger(d.sample) && Number.isFinite(d.health))
        .slice(focus ? -MAX_DEATHS : -1).map((d) => ({ player: p, death: d })));
    if (deaths.length) {
        lines.push('## Movement estimates near recorded deaths',
            'Times are recorded deaths. Health, combat and movement describe the last live sample. Travel covers up to 15 nominal seconds of continuous horizontal samples. Nearby counts use the recorded killer position or separately aligned paths around the death. They exclude the victim. Untracked players may be nearby.',
            ...deaths.sort((a, b) => a.death.at - b.death.at).map(({ player, death }) => snapshot(player, death)));
    } else {
        lines.push('No reliable movement evidence near deaths for this review.');
    }
    return lines;
}

/** A kill or death ties a player to a window. Silence in this log says nothing about attendance. */
export function fightEvidence(fights, players) {
    const focus = players.find((p) => p.focus);
    const labels = new Map(players.map((p) => [p.slot, p.hero]));
    return fights.map((fight) => {
        const events = [];
        if (focus) {
            for (const victim of players) {
                for (const d of victim.deathLog) {
                    if (d.at < fight.from || d.at > fight.to) continue;
                    if (victim === focus) events.push({ at: d.at, action: labels.has(d.by) ? 'died to ' + labels.get(d.by) : 'died' });
                    else if (d.by === focus.slot && victim.team !== focus.team) events.push({ at: d.at, action: 'killed ' + victim.hero });
                }
            }
        }
        const log = events.sort((a, b) => a.at - b.at).map((e) => `${clock(e.at)} ${e.action}`);
        const note = log.length ? ` (${focus.hero} ${log.join(', ')})` : '';
        return `${clock(fight.from)}–${clock(fight.to)} Team 1 lost ${fight.lost[0]}, Team 2 lost ${fight.lost[1]}${note}`;
    });
}
