# Audit Currency

A small browser extension that turns the **Done / Received** numbers on your school's audit-ratio card into a simple **coin balance**, and shows what each audit will give you or cost you.

It adds a small gold panel in the bottom-right corner of the school site. It reads your ratio values from the page and gets project XP and group bounds from the school's own API; its estimates and settings stay in your browser.

> Not affiliated with the school. It only helps you read your own numbers.

## What it shows

### Balance and ratio

The panel shows your coin balance, audit ratio, and whether you can submit a project (ratio of at least `0.5`). Colors are green for safe, amber when close to the limit, and red when locked or showing a cost.

On the audit-ratio page, a matching coin badge appears between the large ratio and the Done / Received bars:

<p><img src="screenshots/ratio-original.png" alt="Audit-ratio card before the extension" width="360"> <img src="screenshots/ratio-withcoins.png" alt="Audit-ratio card with the extension's coin badge" width="360"></p>

### Receiving audits

Choose the project you submit (or enter its XP) and set your group size. The **Receiving** tab shows the effect of one audit and all five audits on your coins and ratio, before and after.

<p><img src="screenshots/extension-withprojectlist.png" alt="Extension Receiving tab with the project list open" width="360"></p>

### Project-page cost

Below a project's XP, a compact, dark-gold line shows the ratio and coin cost of receiving all five audits. It uses the group's fixed size when available, shows a range when group size can vary, and otherwise falls back to the Receiving-tab group-size setting. Estimates use the latest Done / Received values the extension has seen.

<p><img src="screenshots/projectpage.png" alt="Project page showing the estimated ratio and coin cost" width="600"></p>

### Doing audits

Enter projects you plan to audit and use **+ Add another audit** to build a plan. The **Doing** tab fills in XP from the school's project data and shows the plan's effect on your coins and ratio. If locked, it tells you whether the plan would unlock submission or how many times to complete it. You can override an XP value by typing it; **↺** restores the school's value.

### Audit-list ratios

On a project page, the extension reads each audit-list member's user ID and checks it against `audit-ratio-allowlist.json`. It requests profile data only for listed IDs, then adds a compact `Their Ratio: <value>` badge beside their login. The five listed members with the lowest ratios among pending audits are marked green with `Recommended`.

<p><img src="screenshots/auditlist_withratios.png" alt="Project audit list showing member ratios and recommended audit partners" width="600"></p>

To enable ratios for specific members, add their login and numeric user ID to the JSON file. The login is included for easy recognition; matching uses the numeric ID:

```json
{
  "users": [
    { "login": "whatever", "userId": "3753" },
    { "login": "however", "userId": "3889" }
  ]
}
```

Find an ID in the member's profile link (`/intra/gritlab/users/<id>`). Save the file, reload the extension, and refresh the project page. An empty list disables all profile requests and ratio badges.

## How the coins work

```
coins = Done - 0.5 x Received          (0 or more  <=>  ratio is at least 0.5)
```

- **Doing:** one audit adds the full project XP to Done.
- **Receiving:** one audit adds `project XP / group size` to Received. Receiving all 5 audits adds five times that amount.
- The Receiving-tab group size is set by hand. Doing an audit is always alone, so there is no group size on the Doing tab.
- **Receiving** an audit costs half of what it moves (0.5 x). **Doing** one gives all of it. That is the same asymmetry the ratio already has.

The balance calculation uses the Done and Received numbers shown on the page. The `1 kB = 1 coin` rate can be changed (see Settings).

## Install

You do not need the Chrome Web Store. This version is configured for `https://01.gritlab.ax/*`; load the folder yourself:

1. **Load it.**
   - **Chrome / Edge / Brave:** open the extensions page (`chrome://extensions`, `edge://extensions` or `brave://extensions`), turn on **Developer mode**, click **Load unpacked**, and pick this folder.
   - **Firefox:** open `about:debugging`, choose **This Firefox**, click **Load Temporary Add-on**, and select `manifest.json`. Temporary add-ons disappear when Firefox restarts.
2. **Open the page that has the audit ratio card** (the one with Done and Received) at least once. The panel needs those numbers before it can show your balance.

For another campus, update the host in `manifest.json` and check `OBJECT_API_PATH` in `content.js`.

After you change a file in the folder, click the reload button on the extensions page and refresh the school page.

## Using it

- **Open the main page once** whenever you want fresh numbers. The panel keeps showing the last numbers it saw on every other page of the site, with a note saying how old they are.
- Click **-** in the panel header to collapse it, and **+** to open it again.
- If the coin badge does not appear on the page, the extension could not find the spot between the ratio and the Done / Received bars. The side panel still works.
- Your project XP boxes and the tab you last used are remembered.

## Settings

The rules are constants at the top of `content.js`:

| Setting | Default | Meaning |
|---|---|---|
| `AUDITS_PER_PROJECT` | `5` | Audits needed per project |
| `MIN_RATIO` | `0.5` | Minimum ratio to submit a project |
| `COUNT_EXTRA_IN_TOTALS` | `false` | Also add the small "+ 1.26 kB" under Done to your total |
| `COINS_PER_KB` | `1` | How many coins 1 kB is worth |
| `WARN_MARGIN` | `0.1` | Ratio within this much of `MIN_RATIO` shows amber |
| `OBJECT_API_PATH` | `/api/object/gritlab` | Where the school site lists its projects. This is campus-specific, so change it for another campus |
| `BASE_XP_TO_KB` | `0.001` | The school data gives XP in bytes (9200 = 9.2 kB) |

## Limitations

- **Receiving-tab group size is set by hand.** The project-page estimate uses group bounds from the current curriculum's project data, falling back to the Receiving-tab setting if those bounds are missing.
- The project XP comes from the school's `baseXp` value. It has not been checked against the XP you actually get paid out for a finished project or audit, so compare with one real audit before trusting the numbers.
- It finds the numbers by the labels **"Done"** and **"Received"** on the card. If your school uses different words, or changes the page a lot, the panel will not appear until the script is adjusted.
- Audit-list ratios are fetched only for IDs in `audit-ratio-allowlist.json`, using `/api/profile/public/gritlab?userId=<id>`. If that API changes or rejects the request, the badge shows `?`.
- Audit-ratio requests use exact local-storage keys for the JWT token and and for the session ID. This matches the current school. If another campus stores them under different keys, update them in `content.js`.
- It was built around one specific page layout. Other schools or versions of the page may need small changes.
- The group-size rule (XP divided by group size) is an assumption, not confirmed.

## Privacy

- It runs only on `https://01.gritlab.ax/*`, as configured in `manifest.json`.
- It reads the Done and Received values on the audit-ratio page.
- On project pages, it reads audit-list user IDs, checks the local allowlist, and requests public profile ratios only for listed IDs.
- For those profile requests, it uses exact-key lookup in `localStorage` for `hasura-jwt-token` and `session`. It does not enumerate or search through the whole storage. These keys match the current school; another campus may need different keys.
- Once a day it requests project names, XP, and group bounds from `/api/object/gritlab` on the same school site, using your normal login.
- It keeps the project data, your last-seen ratio values, and your settings in the browser's extension storage (`storage` permission).
- It does not send data to an extension-operated or third-party server. There is no tracking.

## Troubleshooting

- **Nothing shows up:** check that the domain in `manifest.json` matches the site exactly, reload the extension, and refresh the page. Make sure you have visited the page with the Done and Received card.
- **Wrong numbers:** the panel reads the first "Done" and "Received" it finds. Check whether the page has other cards with the same labels.
- **Numbers look old:** open the main page; the panel updates there.
- **"Couldn't load the project list":** the message in the Doing tab shows the reason, for example `HTTP 401` or `HTTP 403`. Check that you are logged in, and that `OBJECT_API_PATH` in `content.js` matches the address the site uses for its project list. You can still type the XP by hand.
- **Ratios are missing:** confirm the person's numeric user ID is in `audit-ratio-allowlist.json`, then reload the extension and refresh the page.

## Files

```
manifest.json     extension description, permissions and which pages it runs on
audit-ratio-allowlist.json  user IDs whose audit ratios may be fetched
content.js        reads the page and draws the panel
icons/            16, 48 and 128 px icons (icon-512-source.png is the large original)
screenshots/      images embedded in this README
README.md         this file
```
