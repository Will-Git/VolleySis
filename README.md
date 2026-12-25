# VolleySis

Volleyball match analysis from the video, in the browser.

- **The video stays on your computer.** The browser reads it directly, even when it weighs several gigabytes.
- **Your team:** serve, reception, setting, attack, block and dig, player by player and set by set.
- **The opponent:** start and end of every serve and attack on a court, with the type of hit.
- **The rotations of both teams:** points won and lost in each of the six, on serve and on reception.
- **From a figure to the video:** click a statistic to watch the passages behind it.
- **A link for the players:** it gathers the published matches of the team. Each player picks her name to see her statistics and clips, or looks at those of the whole team. It can ask for an access code, and never shows the opponent analysis.
- **A link per match,** if you prefer: statistics only, or with clips.
- **Light clips:** they are cut on your computer. Only these clips are sent to the server, and they can expire after a while.
- **An account per coach,** by invitation. Everyone only sees their own matches.
- **An export for DataVolley** (`.dvw`), for the coaches who use it.
- **In French and English,** and ready for [other languages](#add-a-language).

## Browser

A recent version of Chrome or Edge is recommended. Cutting clips needs WebCodecs and an `https` address (or `localhost`). MP4 videos in H.264 work everywhere; HEVC videos from phones depend on the computer.

## Recording a match

| Key | Effect |
| --- | --- |
| Digits | Number of the player, then the result once the skill is chosen |
| `S` `R` `P` `A` `B` `D` | Serve, reception, set (pass), attack, block, dig |
| `F` `V` | Opponent error, opponent point |
| `E` | Switch teams |
| `Space`, `←` `→` | Play or pause, 3 seconds back or forward (10 with `Shift`) |
| `C` | Substitution: with `7` `C` `12`, number 12 comes in for 7 |
| `Esc`, `Ctrl` + `Z` | Drop the entry, undo the last action |

`7` `A` `4` records a kill by number 7. The action keeps the time of the first key.

Choose the lineup at the start of a set: only the players on the court can then be picked. Substitutes come in with a substitution, and take the place of the player going out.

To follow the rotations, click the six players from position 1 to position 6 in the same window, and give the position of the opposing setter. Nothing else has to be recorded: the rotations follow from the points, and a recorded serve puts them right if a point was forgotten. It also works on a match recorded earlier.

For the opponent, a click on the court is enough to start: from the end line it is a serve, closer to the net an attack.

A match can have a single video, or one per set. The set is read from the file name ("set 2"), otherwise the videos follow one another in order.

The score comes from the actions. Two actions giving a point less than 8 seconds apart, without a serve in between, count as the same rally.

## Statistics

The efficiency of a skill is `(positive − negative) ÷ (positive + negative)`, from −100 % to +100 %. `+` and `++` are positive, `−` is negative (and so is a late block), and `0` does not count. It is computed in one place, `src/lib/stats.ts`.

A rotation is named after the position of the setter: P1 when the setter is in position 1. If the setter is substituted, the rotation keeps its name.

## Export for DataVolley

The "Match" menu writes a `.dvw` file. The format is not published: the export follows the files and readers of the [openvolley](https://openvolley.org) project. It was read back with one of them, but **has not been opened in DataVolley itself yet**. Reports are welcome.

The file holds what VolleySis records, which is less than a DataVolley scout:

- Our team is written as the home team.
- Serves without a type, and all receptions, are written as float serves. The type of attack (high, quick…) is not recorded: it is written as "other".
- Our attacks have no zone; those of the opponent have their zones and coordinates.
- A late or misplaced block becomes a poor block. A block-out keeps its result only.
- Without starting positions, the lineups are empty. The opposing lineup only holds the players whose serve was recorded.
- When only our reception is recorded, the serve of the opponent is added, with the grade it implies.
- Libero replacements, timeouts and combinations are missing, and the times are those of the video.

## Install on a server

You need a Linux server with Docker, and a domain name whose A record points to it.

```sh
cp .env.example .env      # then set your domain in .env
docker compose up -d --build
docker compose logs volleysis
```

The log shows a link, valid for 7 days, to create the first account. This account is the administrator: it invites the other coaches from the home page.

**Update:** `git pull && docker compose up -d --build`

**Back up** the matches, the accounts and the shared clips:

```sh
docker compose exec -T volleysis tar czf - -C /data . > volleysis-$(date +%F).tar.gz
```

## Develop

Node.js 22.18 or later.

```sh
npm install
npm run server            # API on port 3000
npm run dev               # interface, with live reload
npm test
npm run build && npm run test:walkthrough -- a-video.mp4
npm run build:trial       # a single HTML file, without server or sharing
```

- `src/lib`: data model, statistics, keyboard entry and video cutting, without interface.
- `src/components`, `src/pages`: React interface.
- `src/i18n`: translations.
- `server`: Express API. The data are JSON files, one folder per account.

### Add a language

The English text in the code is the key of each translation. Copy `src/i18n/fr.ts`, translate the values, then list the new dictionary in `src/i18n/index.ts`. A missing text falls back to English.

## Contributing and licence

Changes go through a pull request.

VolleySis is distributed under the [AGPL-3.0](LICENSE) licence. If you put a modified version online, you must offer its source code to its users: remember to change the link in `src/components/Footer.tsx`.

Video cutting uses [Mediabunny](https://mediabunny.dev) (MPL-2.0).
