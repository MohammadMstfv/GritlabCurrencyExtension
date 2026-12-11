# Audit Currency

A small browser extension that turns the **Done / Received** numbers on your school's audit-ratio card into a simple **coin balance**, and shows what each audit will give you or cost you.

It adds a small gold panel in the bottom-right corner of the school site. It only reads what is already on your screen and keeps everything in your own browser.

> Not affiliated with the school. It only helps you read your own numbers.

## What it shows

- **Your balance** in coins, your audit ratio, and whether you can currently submit a project (ratio of at least 0.5).
- **Color coding:** green = fine, amber = close to the limit, red = locked or a cost.
- **Receiving tab:** pick the project you submit from the list (or type its XP) and set your group size. It shows what one audit costs you, and what all of its audits cost. The change in your currency and the change in your ratio are shown on separate lines, each as before → after.
- **A coin badge on the page:** on the page with the audit ratio card, your coin balance is shown between the big ratio and the Done / Received bars.
- **Doing tab:** type the name of each project you are going to audit and pick it from the list. Use **+ Add another audit** to build a plan with several audits. The extension fills in each project's XP from the school's own data and shows the effect of the whole plan on your coins and ratio before and after. If you are locked, it also shows whether this plan is enough to unlock submission or how many times the plan must be completed. You can still type an XP by hand to override it, and the **↺** button next to each XP box puts the school's value back. The button is greyed out when the XP already matches.

## Screenshots

<img src="screenshots/ratio-original.png" alt="Original ratio section" width="400" height="400" padding="5"><img src="screenshots/ratio-withcoins.png" alt="Ratio section with the extension" width="400" height="400" padding="5">
<img src="screenshots/extension-withprojectlist.png" alt="Extension showing the project list" width="400">

## How the coins work

```
coins = Done - 0.5 x Received          (0 or more  <=>  ratio is at least 0.5)
```

- **Doing:** one audit adds the full project XP to Done.
- **Receiving:** one audit adds `project XP / group size` to Received. Receiving all 5 audits adds five times that amount.
- Group size is set by hand. Doing an audit is always alone, so there is no group size on the Doing tab.
- **Receiving** an audit costs half of what it moves (0.5 x). **Doing** one gives all of it. That is the same asymmetry the ratio already has.

The panel only needs the Done and Received numbers, which it reads from the page. The 1 kB = 1 coin rate can be changed (see Settings).

## Install

You do not need the Chrome Web Store. You load the folder yourself.

1. **Set your school's domain.** Open `manifest.json` and replace `YOUR-SCHOOL-DOMAIN` with the address of your school's site, for example `https://school.example.com/*`. If the site uses several subdomains, use `https://*.school.example.com/*`.
2. **Load it.**
   - **Chrome / Edge / Brave:** open the extensions page (`chrome://extensions`, `edge://extensions` or `brave://extensions`), turn on **Developer mode**, click **Load unpacked**, and pick this folder.
   - **Firefox:** open `about:debugging`, choose **This Firefox**, click **Load Temporary Add-on**, and select `manifest.json`. Temporary add-ons disappear when Firefox restarts.
3. **Open the page that has the audit ratio card** (the one with Done and Received) at least once. The panel needs to see those numbers before it can show anything.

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

- **Group size is set by hand.** The school's data only gives the allowed range for a project (shown in a note under the project box), not your actual group.
- The project XP comes from the school's `baseXp` value. It has not been checked against the XP you actually get paid out for a finished project or audit, so compare with one real audit before trusting the numbers.
- It finds the numbers by the labels **"Done"** and **"Received"** on the card. If your school uses different words, or changes the page a lot, the panel will not appear until the script is adjusted.
- It was built around one specific page layout. Other schools or versions of the page may need small changes.
- The group-size rule (XP divided by group size) is an assumption, not confirmed.

## Privacy

- It runs only on the domain you put in `manifest.json`.
- It reads the Done and Received numbers shown on the page.
- Once a day it asks the school's own site for its list of projects (the same site you are logged in to, using your normal login) and keeps the names and XP in your browser.
- It saves those numbers and your settings in your browser's own extension storage (`storage` permission).
- It does not send anything anywhere. There is no server and no tracking.

## Troubleshooting

- **Nothing shows up:** check that the domain in `manifest.json` matches the site exactly, reload the extension, and refresh the page. Make sure you have visited the page with the Done and Received card.
- **Wrong numbers:** the panel reads the first "Done" and "Received" it finds. Check whether the page has other cards with the same labels.
- **Numbers look old:** open the main page; the panel updates there.
- **"Couldn't load the project list":** the message in the Doing tab shows the reason, for example `HTTP 401` or `HTTP 403`. Check that you are logged in, and that `OBJECT_API_PATH` in `content.js` matches the address the site uses for its project list. You can still type the XP by hand.

## Files

```
manifest.json     extension description, permissions and which pages it runs on
content.js        reads the page and draws the panel
icons/            16, 48 and 128 px icons (icon-512-source.png is the large original)
README.md         this file
```