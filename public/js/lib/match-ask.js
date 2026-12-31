/**
 * Whether a question only asks to have a match looked at, and which one. Such a question needs no AI to be understood.
 * Strict on purpose: whatever it is not sure about goes to the coach. Pure functions.
 */

/** A longer question says more than which match. */
const LONGEST = 90;
const NOUN = '(?:match|matches|game|games)';
const LATEST = '(?:very )?(?:last|latest|newest|most recent)';
const KIND = '(?:(?:ranked|standard|deadlock) )?';

/** To see it, not to hear about it. */
const LOOK = /\b(?:show|pull up|pull|open|bring up|see|watch|replay|view|display|load)\b/;
const REVIEW = /\b(?:analy[sz]e|analy[sz]ing|analysis|review|go through|go over|walk me through|look at|look into|check|break down|breakdown|judge|grade|rate|coach|critique|study|evaluate|what went wrong|what happened|what did i do|what could i|how did i (?:do|play)|how was|why did (?:i|we) lose|tell me about|talk about|feedback on|help me with)\b/;
/** What the answer would have to be about something else for. */
const MORE = /\b(?:how (?:to|do|can|should)|should|buy|build|items?|counter|against|versus|vs|pick|next|win more|better at|improve)\b/;

const LINK = /#\/match\/(\d{1,15})(?:\?\S*?\bfocus=(\d{1,10})\b)?/;
const NUMBER = /(?<![\d.,:/=])\d{7,12}(?![\d.,:]*\d)/g;

const plain = (text) => text.normalize('NFKC').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d"]/g, '').replace(/\s+/g, ' ').trim();
const safe = (text) => { const n = Number(text); return Number.isSafeInteger(n) && n > 0 ? n : null; };

/** Whose match it is: { mine } or { accountId }, and whether it is the last one. null when the words name no match. */
function whichMatch(text, players) {
    const own = text.match(new RegExp(`\\b(?:my|our) (?:own )?(${LATEST} )?(?:recent )?${KIND}(${NOUN})\\b`));
    if (own) return { mine: true, accountId: null, last: Boolean(own[1]) && !/s$/.test(own[2]) };
    if (new RegExp(`\\b(?:one|some|any) of (?:my|our) (?:last |latest |recent )?${KIND}${NOUN}\\b`).test(text)) return { mine: true, accountId: null, last: false };
    for (const { accountId, name } of players) {
        const called = plain(name);
        const at = called.length > 1 ? text.indexOf(`${called}'`) : -1;
        if (at < 0 || (at > 0 && text[at - 1] !== ' ')) continue;
        const theirs = text.slice(at + called.length).match(new RegExp(`^'s? (${LATEST} )?(?:recent )?${KIND}(${NOUN})\\b`));
        if (theirs) return { mine: false, accountId, last: Boolean(theirs[1]) && !/s$/.test(theirs[2]) };
    }
    const some = text.match(new RegExp(`\\b(?:a|the|one|this|that) (${LATEST} )?(?:recent )?${KIND}(${NOUN})(?! (?:mode|plan|sense)\\b)\\b`));
    return some ? { mine: false, accountId: null, last: Boolean(some[1]) && !/s$/.test(some[2]) } : null;
}

/**
 * @param {string} question
 * @param {{ accountId: number, name: string }[]} players the saved ones, who can be called by name
 * @returns {{ matchId: number | null, accountId: number | null, mine: boolean, last: boolean, look: boolean } | null}
 *   mine: the match of whoever asks. last: the newest one, otherwise there is a choice. look: only show it, without a review.
 */
export function readMatchAsk(question, players = []) {
    const link = question.match(LINK);
    const text = plain(question.replace(/\S*#\/match\/\S*/, ' '));
    if (text.length > LONGEST || MORE.test(text)) return null;
    const look = LOOK.test(text) && !REVIEW.test(text);
    if (link) return { matchId: safe(link[1]), accountId: safe(link[2]), mine: false, last: false, look };

    const numbers = text.match(NUMBER) ?? [];
    // Account numbers look the same, so a number counts when it stands alone or is called a match.
    const named = new RegExp(`\\b${NOUN}(?: (?:id|number|no\\.?))?:? #?\\d`).test(text);
    if (numbers.length === 1 && (named || text.replace(/^#/, '') === numbers[0])) return { matchId: safe(numbers[0]), accountId: null, mine: /\bmy\b/.test(text), last: false, look };
    if (numbers.length) return null;

    const which = whichMatch(text, players);
    if (!which) return null;
    // "my last match" says enough by itself.
    const alone = which.last && text.split(' ').length <= 5 && !/\?$/.test(text) && !/\b(?:was|is|won|lost|had|did)\b/.test(text);
    return LOOK.test(text) || REVIEW.test(text) || alone ? { matchId: null, ...which, look } : null;
}
