# VolleySis

Volleyball match analysis from the video, on your own computer.

**[Download VolleySis](https://github.com/will-git/volleysis/releases/latest/download/volleysis.html)**, then open the file with Chrome or Edge. It is a single web page: nothing to install, no account, no server, and it works offline.

- **Everything stays on your computer.** The page is not allowed to contact any site. It reads the video directly, even when it weighs several gigabytes.
- **Your matches are files** in a folder you choose, with their video clips.
- **Two analyses per match,** each recorded on its own: your team, to give feedback to your players, and the opponent, to prepare the return match.
- **Your team:** serve, reception, setting, attack, block and dig, player by player and set by set.
- **The opponent:** start and end of every serve and attack on a court, with the type of hit.
- **The rotations,** if you keep the score by hand: points won and lost in each of the six, on serve and on reception.
- **From a figure to the video:** click a statistic to watch the passages behind it.
- **Video clips:** the passages you keep are cut into light MP4 files, one per action or as a single montage, ready to send.
- **An export for DataVolley** (`.dvw`), for the coaches who use it.
- **In French and English,** and ready for [other languages](#add-a-language).

## Your files

Choose a folder on the home page, such as `Documents/VolleySis`. Every match gets its own sub-folder, saved while you work:

```
VolleySis/
  2026-01-10 Home Club - Visitors/
    match.json                             the whole analysis
    set1_007m12_7-sacha-attack-kill.mp4    a saved clip
```

- **Open them again:** choose the same folder, on this computer or another one. The browser asks for your agreement after each restart.
- **Without the match video,** the statistics stay complete and the saved clips still play. If you also put the match video in the sub-folder, it opens by itself.
- **Clips are cut on request,** with "Save the clips in the folder" in the Clips tab. Cutting needs the match video once.
- **Back up** by copying the folder. The browser keeps a working copy too, but clearing its data deletes that copy.
- If a match was changed in two places, the most recent version wins.

## Browser

Use a recent version of Chrome or Edge on a computer. Firefox and Safari cannot save to a folder: matches stay in the browser, and are exported one by one from the "Match" menu. iPads and phones do not open a downloaded web page properly.

MP4 videos in H.264 work everywhere. HEVC videos from phones depend on the computer.

## Recording a match

| Key | Effect |
| --- | --- |
| Digits | Number of the player, then the result once the skill is chosen |
| `S` `R` `P` `A` `B` `D` | Serve, reception, set (pass), attack, block, dig |
| `F` `V` | Point for us, point for them, when the score is kept by hand |
| `Space`, `←` `→` | Play or pause, 3 seconds back or forward (10 with `Shift`) |
| `C` | Substitution: with `7` `C` `12`, number 12 comes in for 7 |
| `Esc`, `Ctrl` + `Z` | Drop the entry, undo the last action |

`7` `A` `4` records a kill by number 7. The action keeps the time of the first key.

Choose "My team" or "Opponent" at the top: the recording, the statistics and the clips are those of this team only. Both analyses share the videos and the sets.

Choose the lineup at the start of a set: only the players on the court can then be picked. Substitutes come in with a substitution, and take the place of the player going out.

For the opponent, a click on the court is enough to start: from the end line it is a serve, closer to the net an attack.

A match can have a single video, or one per set. The set is read from the file name ("set 2"), otherwise the videos follow one another in order.

**Sets.** Click "Next set" when a set starts. The analysis of the other team then finds the sets by itself.

**Score.** It is never deduced from the actions, since only one team is recorded at a time. Either leave it out, type the final score of each set in the match settings, or tick "Keep the score by hand" and give each point with `F` or `V`.

**Rotations.** They follow from the points, so they need the score kept by hand. Click our six players from position 1 to position 6 in the lineup, and give the position of the opposing setter in the analysis of the opponent. A recorded serve puts the rotations right if a point was forgotten.

Matches recorded with an earlier version keep their actions and points. The score is shown if they followed the rotations, otherwise once "Keep the score by hand" is ticked.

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
- Both analyses go into the same file. Without the score, it holds the actions without the points.
- Without starting positions, the lineups are empty. The opposing lineup only holds the players whose serve was recorded.
- When only our reception is recorded, the serve of the opponent is added, with the grade it implies.
- Libero replacements, timeouts and combinations are missing, and the times are those of the video.

## Develop

Node.js 22.18 or later.

```sh
npm install
npm run dev               # with live reload
npm test
npm run build             # writes dist/index.html, the file people download
npm run test:walkthrough -- a-video.mp4
```

- `src/lib`: data model, statistics, keyboard entry, files and video cutting, without interface.
- `src/components`, `src/pages`: React interface.
- `src/i18n`: translations.

To publish a version, change its number in `package.json`: once on `main`, GitHub builds the file and publishes it.

### Add a language

The English text in the code is the key of each translation. Copy `src/i18n/fr.ts`, translate the values, then list the new dictionary in `src/i18n/index.ts`. A missing text falls back to English.

## Contributing and licence

Changes go through a pull request.

VolleySis is distributed under the [AGPL-3.0](LICENSE) licence. If you distribute a modified version, offer its source code too: remember to change the link in `src/components/Footer.tsx`.

Video cutting uses [Mediabunny](https://mediabunny.dev) (MPL-2.0).
