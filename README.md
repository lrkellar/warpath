# RW Target Finder (Torn ranked wars)

One filterable table of the enemy faction: location, hospital status and timer, FF Scouter
estimated stats against yours, "can beat", last action, and profile / attack links, plus a
side panel of your own faction members in the same place.

Unofficial fan tool. It runs entirely in the browser: your Torn key goes straight from the page
to api.torn.com and ffscouter.com, and is stored only in that browser.

## Share it
`docs/index.html` is the whole app in one file (rebuild it with `node build.js` after changes).
- **Send the file** – a teammate can open it by double-clicking; no install.
- **GitHub Pages** – push this folder to a public repo and turn on Pages for the `main` branch (root or `/docs` both work).

## Run locally while developing
Double-click `start.bat`, or run `node server.js` and open http://localhost:8787 (Node 18+).

## Use
- Paste a Torn **Limited** API key in Setup and press *Save and load live data*. Leave the faction ID blank
  to use your current ranked-war opponent. The same key is used for FF Scouter; if it is not registered there yet, the page offers a one-click registration.
- The war box also shows the burn-down: the amount the lead target drops each hour once the war is 24 hours old (1% of the original target), and a countdown to when the falling target meets the current lead.
- Tick *Xanax* or *Vicodin* in the header while on that cooldown: your stats are counted 35% lower or 25% higher when working out who you can beat, and the page takes a red or blue haze as a reminder.
- The header shows the current ranked war: both scores, lead against the target, and each side's chain with its timer.
- The Sort box above the table shows the first sort (the header you clicked) and lets you pick a second sort and its direction; the second sort applies only to players matching your filters. Shift+click a header does the same. Last action sorts Online, Idle, Offline, then by time.
- The Revives column shows each enemy's revive setting: On (anyone), Faction only, or Off. It can be filtered and sorted like the others.
- Click the funnel on a column header for Excel-style filters. Example: Location = Japan, Can beat = Yes.
- Stat figures are FF Scouter estimates (shown with ~). The tag beside each is its age (amber over 30 days, red over 90); hover for the source.
- Matches stay on top; the rest of the faction is greyed out below a gap.
- *Show the team* (or *Show local team* once a location is picked) lists your own members under the same location / status / activity filters.
- Until someone unlocks and loads with a working key, the page shows a randomly generated demo faction.
