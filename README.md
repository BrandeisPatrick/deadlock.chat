# Deadlock Stats

**Player search, match breakdowns, hero statistics and an AI coach for [Deadlock](https://store.steampowered.com/app/1422450/Deadlock/).** Free, no account, made for the phone first.

### ▶ [Open the site](https://brandeispatrick.github.io/deadlock.chat/)

| Players | A match | Stats | Coach |
|---|---|---|---|
| <img src="docs/screenshots/home.webp" width="200" alt="The home page with example players and their last ten ranked matches"> | <img src="docs/screenshots/match.webp" width="200" alt="A match with letters from S to D for four numbers"> | <img src="docs/screenshots/heroes.webp" width="200" alt="Heroes by win rate"> | <img src="docs/screenshots/coach.webp" width="200" alt="The coach shows what a player is good and bad at: six letters, with the weakest marked"> |

Data comes from the community-run [Deadlock API](https://api.deadlock-api.com/docs). This project is not affiliated with Valve. The [MIT license](LICENSE) covers the code.

## Features

- **Player search** by Steam name, with live suggestions. Also accepts numeric profile links, SteamID64, SteamID3, Steam account IDs and match IDs. A short number may identify a match or a player. Pick the Steam profile to open the player's history. For namesakes, compare SteamID64 or use the numeric profile link. For custom Steam links such as `/id/name`, search by display name instead.
- **Player profiles**: rank, form, heroes, teammates, opponents and full match history.
- **Match breakdowns** show the scoreboard, lanes, soul lead, objectives, items, who killed whom and how even the match looked beforehand.
- **Map replay** plays the whole match on the map: every hero at once, with a time slider, three speeds, jumps from death to death and a trail behind the hero you follow.
- **Movement and farm** lets you scrub a hero's track, jump to a recorded death and compare changes in resources and combat between checkpoints. Street Brawl shows movement and combat.
- **Coach** answers with pictures and few words: which hero fits you, who beats a hero, what to buy, how a player plays. When it needs to know more, it asks back with buttons to tap. Send a screenshot of a lobby or a scoreboard, type a question, or let it walk you through the key moments of a match: one screen each, with the whole map as it stood, what happened and what to do next time. Say "analyze my last match", or "show me match 159225071" and tap a hero. Claude writes the words, and every number comes from public match data.
- **Matchups**: which opponents and partners go better or worse than expected, head-to-head numbers and items that do better against a given hero.
- **Draft tool**: win estimate for 6v6 drafts and suggestions for the next pick.
- **Hero and item statistics** by rank and time window.
- **Sync**: saved players refresh in the background, open pages stay available offline, and a link moves your players to another device.

## Reading a match

Search for `187900814`, choose the Steam account and open match `159225071`. The direct link is `#/match/159225071?focus=187900814`. A phone shows the result and four headline stats first. Tap a player for exact numbers and expand the damage, item, ability, income or death rows. Switch team tabs to inspect the other six heroes.

Open **Map replay** and press play, or step through the deaths. A cross marks a dead hero until they are back. Positions come about once a second. A teleport adds two samples to a path, so the replay finds the teleports and checks them against the time and place of every kill and death. In 26 test matches, kills and deaths kept out of that check were 2 metres off at the median, and nine in ten were within 10 metres. A hero without a usable path is left out and named below the map.

Use **Jump to stats** to open **Movement and farm**, pick a hero and choose a death. The orange cross marks the recorded location. The slider follows positions in sample order. Pink dots trace recent live samples. Gaps have no known live position.

- Death times come from the event log. Paths have an optional interval and no per-point timestamp or player start offset. In this example, the death at **34:23** matches sample **2,089**. The sample number cannot be used as elapsed seconds. The [game schema](https://github.com/SteamDatabase/Protobufs/blob/master/deadlock/citadel_gcmessages_common.proto) stores separate times for the damage matrix.
- Health, movement and combat labels refer to the last reliably matched live sample. Distance covers up to 15 nominal seconds in the horizontal plane. It stops at gaps and large jumps. Nearby counts estimate how many tracked players were within 25 metres of the death. Unknown players could also have been there. A path alone cannot establish vision, intent or attendance at a fight.
- Checkpoints show the change between two recorded stat samples. Their counters can differ from the final scoreboard and from times in the event log. When complete event logs disagree with counters, the app identifies both sources. A dash or an unavailable message marks missing values. The damage breakdown counts only aggregate damage categories that reconcile to each player's final hero damage.

In **Data**, **Export JSON** saves a summary with player records, movement estimates and checkpoint changes. **Full match JSON** saves the original API response, including account IDs, available paths, health, combat and movement states, player stats, deaths, items and the damage matrix. Review a file before sharing it.

Both exports use one match metadata request. The browser keeps the full response in IndexedDB, compressed where supported. Cached matches reopen offline if the browser retains the data. Older cached scores can still open offline and gain full records when reopened online. Some matches lack movement data altogether.

## Getting started

Needs Node.js 22 or newer. There is nothing to compile: the browser runs the files in `public/` as they are.

```bash
git clone https://github.com/BrandeisPatrick/deadlock.chat.git
cd deadlock.chat
npm install
npm run dev        # edit and test the source at http://localhost:5173/
```

| Command | What it does |
|---|---|
| `npm run dev` | Serve the source files at the root. Includes the old API handlers for local regression tests |
| `npm test` | Run unit tests |
| `npm run gather` | Refresh the checked-in snapshots in `public/data/` |
| `npm run build:site` | The same build as below, with the coach and the reviews written ahead of time. This is what goes online |
| `npm run build` | Recreate `_site/`, refresh the four snapshots there, stamp the service worker and check the output. If the API is down, use the checked-in data |
| `npm run preview:pages` | Serve only `_site/` at [the project path](http://localhost:4173/deadlock.chat/) without backend routes or hosting headers |

### Where it runs

| Address | How it is updated |
|---|---|
| [brandeispatrick.github.io/deadlock.chat](https://brandeispatrick.github.io/deadlock.chat/) | [A workflow](.github/workflows/pages.yml) tests, builds and publishes every push to `main` |
| [deadlock-stats.derby-night.workers.dev](https://deadlock-stats.derby-night.workers.dev) | `npm run deploy`, with a signed-in Wrangler. `npx wrangler rollback` goes back |
| The coach service | `npm run deploy:coach`, see [worker/README.md](worker/README.md) |

Only the contents of `_site/` go online. Tests, the Worker and historical files stay out of it, and the build stops when a file looks like it holds a key. Saved players and offline data belong to one address. The share link behind **Synced**, at the top of every page, moves the players to another.

### The coach

The buttons for heroes, items and players need nothing but public data. Typing "show me my last match" needs nothing else either: the browser understands it by itself (`js/lib/match-ask.js`) and remembers on the device which player you are. Screenshots, other typed questions and match reviews go to a [Cloudflare Worker](worker/README.md), which asks Claude Sonnet 5.6 on the site's account. Visitors never enter a key.

- **Limits.** 30 questions and three reviews a day for each visitor, $2.50 a day and $50 in all. After that the rest of the site goes on without it.
- **Privacy.** A question, its screenshots and the talk so far go to Anthropic. Player names on a screenshot go to the public Deadlock API. The Worker keeps neither. The talk, without its pictures, stays in the visitor's own browser tab until it is closed. For a review the browser only sends the match number and the player's slot.
- **Mistakes.** The coach can be wrong. Numbers that are not in the facts are taken out, but no check catches every sentence.

To run your own copy without the coach, leave `COACH_ORIGIN` unset, as `npm run build` does.

## How it fits together

```
api/                      Legacy server code, excluded from GitHub Pages
  analyze.mjs             Retired route. Returns unavailable and never starts a review
  steam-user.mjs          Steam custom URL lookup
  deadlock-proxy.mjs      Proxy limited to the Deadlock API
public/
  index.html, sw.js       Shell and service worker
  data/                   Hero, ability, item and rank snapshots (generated)
  js/app.js               Entry
  js/core/                Router, UI kit, sync, API access, saved players
  js/lib/                 Pure logic shared by browser, server and tests
  js/ai/                  Static review panel and client, plus server-only prompt code
  js/views/               One module per screen, loaded on demand
  styles/                 base.css and one file per view
worker/                   The coach: a Cloudflare Worker that asks Claude, with a budget that lasts
scripts/                  Local servers, static export, snapshot gathering and checks
tests/unit/               node --test
tests/browser/            Cross-browser checks, including the static build
```

## 🤝 Contributing

We welcome contributions from the community! Here's how you can help:

### 🐛 Found a Bug?
- Check if it's already reported in [Issues](https://github.com/BrandeisPatrick/deadlock.chat/issues)
- Create a new issue with detailed reproduction steps

### 💡 Feature Ideas?
- Open a [Feature Request](https://github.com/BrandeisPatrick/deadlock.chat/issues/new)
- Describe the feature and its benefits to users

### 🔧 Want to Code?

1. **Fork the repository**
2. **Create a feature branch**: `git checkout -b feature/amazing-feature`
3. **Make your changes** following the existing code style
4. **Test thoroughly**: run `npm test` and check the app at phone and desktop widths
5. **Commit your changes**: `git commit -m 'Add amazing feature'`
6. **Push to your branch**: `git push origin feature/amazing-feature`
7. **Open a Pull Request**

## 📄 License

The project's original code is available under the [MIT License](LICENSE). The [font notices](public/fonts/OFL.txt) cover Saira and Saira Stencil One. The export includes both licenses. Third-party artwork, game data and dependencies retain their respective rights.

## 🙏 Acknowledgments

- **Deadlock Community** for game data and feedback
- **Deadlock API Team** for providing comprehensive game statistics
- **Contributors** who help improve the platform
- **Valve** for creating Deadlock

## 📞 Support

- **🐛 Bug Reports**: [GitHub Issues](https://github.com/BrandeisPatrick/deadlock.chat/issues)
- **📧 Contact**: Open an issue for direct contact

---

**⭐ Star this repo if you find it helpful!**

Made with ❤️ for the Deadlock community
