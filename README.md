# Deadlock Stats

**Player search, match breakdowns and hero matchups for Deadlock.** Site-funded Claude reviews are optional and disabled by default.

The site is live at [deadlock-stats.derby-night.workers.dev](https://deadlock-stats.derby-night.workers.dev), on Cloudflare. Pushing to GitHub does not update it. From a clean checkout of `main`, with a signed-in Wrangler, run `npm run deploy`.

To go back to an earlier version, run `npx wrangler rollback`. The old site at batlock.vercel.app is a separate Vercel project that still runs its September 2025 version.

The [MIT license](LICENSE) covers the code.

Start with the [maintainer handoff](HANDOFF.md) for the tested revision, local QA, owner decisions and outstanding release approvals.

## Features

- **Player search** by Steam name, with live suggestions. Also accepts numeric profile links, SteamID64, SteamID3, Steam account IDs and match IDs. A short number may identify a match or a player. Pick the Steam profile to open the player's history. For namesakes, compare SteamID64 or use the numeric profile link. For custom Steam links such as `/id/name`, search by display name instead.
- **Player profiles**: rank, form, heroes, teammates, opponents and full match history.
- **Match breakdowns** show the scoreboard, lanes, soul lead, objectives, items, who killed whom and how even the match looked beforehand.
- **Movement and farm** lets you scrub a hero's track, jump to a recorded death and compare changes in resources and combat between checkpoints. Street Brawl shows movement and combat.
- **Coach** answers the common questions with pictures from public data: who beats a hero, what to buy, how a player plays. With the optional site-funded service it also reads screenshots, answers other questions and walks a player through the key moments of a match, one card at a time. No visitor credentials are requested.
- **Matchups**: which opponents and partners go better or worse than expected, head-to-head numbers and items that do better against a given hero.
- **Draft tool**: win estimate for 6v6 drafts and suggestions for the next pick.
- **Hero and item statistics** by rank and time window.
- **Sync**: saved players refresh in the background, open pages stay available offline, and a link moves your players to another device.

## Reading a match

Search for `187900814`, choose the Steam account and open match `159225071`. The direct link is `#/match/159225071?focus=187900814`. A phone shows the result and four headline stats first. Tap a player for exact numbers and expand the damage, item, ability, income or death rows. Switch team tabs to inspect the other six heroes.

Use **Jump to stats** to open **Movement and farm**, pick a hero and choose a death. The orange cross marks the recorded location. The slider follows positions in sample order. Pink dots trace recent live samples. Gaps have no known live position.

- Death times come from the event log. Paths have an optional interval and no per-point timestamp or player start offset. In this example, the death at **34:23** matches sample **2,089**. The sample number cannot be used as elapsed seconds. The [game schema](https://github.com/SteamDatabase/Protobufs/blob/master/deadlock/citadel_gcmessages_common.proto) stores separate times for the damage matrix.
- Health, movement and combat labels refer to the last reliably matched live sample. Distance covers up to 15 nominal seconds in the horizontal plane. It stops at gaps and large jumps. Nearby counts estimate how many tracked players were within 25 metres of the death. Unknown players could also have been there. A path alone cannot establish vision, intent or attendance at a fight.
- Checkpoints show the change between two recorded stat samples. Their counters can differ from the final scoreboard and from times in the event log. When complete event logs disagree with counters, the app identifies both sources. A dash or an unavailable message marks missing values. The damage breakdown counts only aggregate damage categories that reconcile to each player's final hero damage.

In **Data**, **Export JSON** saves a summary with player records, movement estimates and checkpoint changes. **Full match JSON** saves the original API response, including account IDs, available paths, health, combat and movement states, player stats, deaths, items and the damage matrix. Review a file before sharing it.

Both exports use one match metadata request. The browser keeps the full response in IndexedDB, compressed where supported. Cached matches reopen offline if the browser retains the data. Older cached scores can still open offline and gain full records when reopened online. Some matches lack movement data altogether.

## Getting started

Needs Node.js 22 or newer. There is nothing to compile: the browser runs the files in `public/` as they are.

```bash
git clone --branch bp/gallant-brown-lewc1e https://github.com/BrandeisPatrick/deadlock.chat.git
cd deadlock.chat
npm install
npm run dev        # edit and test the source at http://localhost:5173/
```

| Command | What it does |
|---|---|
| `npm run dev` | Serve the source files at the root. Includes the old API handlers for local regression tests |
| `npm test` | Run unit tests |
| `npm run gather` | Refresh the checked-in snapshots in `public/data/` |
| `npm run build` | Recreate `_site/`, refresh the four snapshots there, stamp the service worker and check the output. If the API is down, use the checked-in data |
| `npm run preview:pages` | Serve only `_site/` at [the project path](http://localhost:4173/deadlock.chat/) without backend routes or hosting headers |

### GitHub Pages

Build with Node.js 22 or newer. The static build requires no package installation or credentials. Run the [browser checks](tests/browser/README.md) against the preview before publication. Publish only the contents of `_site/`. The repository contains historical files, tests and server functions that are intentionally absent from this directory. A Pages deployment can expose all uploaded files even if the repository is private.

The static app calls the community Deadlock API from the browser. No site key or Steam Web API key is used. Keep this repository private. [GitHub Pages on a private repository](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) requires an eligible plan and Pages settings access. If Vercel is connected again, it builds `_site/` from `vercel.json`, and `.vercelignore` keeps the retired functions offline.

Players and offline data are stored per browser origin. A new hostname starts with separate storage. To move a saved player list, use the share link from the original app if available. Players saved on the old site at batlock.vercel.app do not carry over.

### Site-funded reviews and questions

The GitHub Pages app works with coaching offline. Pages cannot store or use an operator secret securely. Visitors never supply a key. The app removes old browser credentials at startup. The three quick questions on the Coach page use only public data and need no service. When the service is configured, a user can choose a hero and request one review, or ask a question with up to three screenshots. Completed responses are saved in that browser. Use **Settings → Delete AI reviews** to clear them.

A separately approved [Cloudflare Worker](worker/README.md) receives only the match number and selected player slot for a review. It retrieves public metadata itself, picks the key moments, fills in every number and asks Claude only for the coach's short lines. No provider selection or model overrides are accepted. A review omits names, account and match IDs, avatars, raw paths and the damage matrix. Public records can still be recognizable. Downloaded files contain identifying data. A question goes to Anthropic with its screenshots and the talk so far, and the player names on them go to the public Deadlock API. The Worker keeps none of it.

The candidate uses Claude Sonnet 5.6. It counts what every review costs and stops for good before a total of $50, with at most a twentieth of that a day and three reviews per network a day. It also stops on the end date the operator sets. Keep the service disabled until the provider hard cap, model pricing, hosting and release approval are verified independently.

Set only the approved public HTTPS Worker origin in `COACH_ORIGIN` when building an enabled client. Leaving it unset creates a statistics-only build. Keep secrets in the Worker environment. Never add a secret to a URL, client file, build variable, test, chat or repository. The Pages build uses a static Content Security Policy because Vercel response headers do not carry over. Other projects on the same hostname share the browser origin. The coach is disabled in frames.

Before publishing, build a clean checkout without AI or Steam credentials. Scan both the source tree and the final `_site/` contents for secrets and resolve each finding. Run the static browser checks against those exact files, then publish only the verified directory. Any rebuild needs its own check because it can fetch newer game data.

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
worker/                   Disabled site-funded Claude service and persistent budget gate
scripts/                  Local servers, static export, snapshot gathering and checks
tests/unit/               node --test
tests/browser/            Cross-browser checks, including the static build
```

Data comes from the community-run [Deadlock API](https://api.deadlock-api.com/docs). This project is not affiliated with Valve.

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

## Roadmap

- [ ] **User Authentication**: Implement secure user login and registration.
- [ ] **Database Integration**: Connect to a database for storing hero and item statistics.
- [ ] **AI Chat Guidance**: In-match item recommendations and strategic advice.

## 📄 License

The project's original code is available under the [MIT License](LICENSE). The [font notices](public/fonts/OFL.txt) cover Saira and Saira Stencil One. The export includes both licenses. Third-party artwork, game data and dependencies retain their respective rights.

## 🙏 Acknowledgments

- **Deadlock Community** for game data and feedback
- **Deadlock API Team** for providing comprehensive game statistics
- **Contributors** who help improve the platform
- **Valve** for creating Deadlock

## 📞 Support

- **🐛 Bug Reports**: [GitHub Issues](https://github.com/BrandeisPatrick/deadlock.chat/issues)
- **💬 Discussions**: [GitHub Discussions](https://github.com/BrandeisPatrick/deadlock.chat/discussions)
- **📧 Contact**: Open an issue for direct contact

---

**⭐ Star this repo if you find it helpful!**

Made with ❤️ for the Deadlock community
