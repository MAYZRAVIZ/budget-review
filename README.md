# Monthly Budget Review (PHP)

A phone-friendly monthly budget app for the Philippines. Amounts are in pesos (PHP), dates use Asia/Manila time.

- **Monthly Budget**: planned vs actual per item, with over/under, add/edit/delete items, and a month selector. Each month is its own record, with "Copy from last month".
- **Expense Tracker**: date, description, category, amount. Add, edit, delete, and filter by category. Actuals in the budget come from these expenses.
- **Spending Analysis**: totals by group (Housing, Food, Health, Transportation, Personal, Loan, Entertainment) with a bar chart; each item's group can be changed. Summary: opening balance, total income, total expenses, difference, total savings, balance forward.
- **No-Touch Savings**: money that must not be spent. Each month has a planned and actual deposit, with deposits listed by date and note. A locked total across all months is shown with a lock icon on the Budget and Analysis screens. Available to spend = income - no-touch deposits - expenses, with a warning if expenses go over it. Money can only leave through an Emergency withdrawal, which needs a reason and typing WITHDRAW, and is logged in red. Optional savings goal with a progress bar. The old Total savings amount is merged into No-Touch Savings, so nothing is counted twice.
- **Debt Tracker**: debt name, amount needed, minimum payment, optional amount paid and remaining, with totals.
- Export CSV, export/import JSON backup, load sample data.

## Privacy

Everything is stored only in this browser's local storage on your device. The app has no accounts, no analytics, no fonts or scripts from other sites, and it sends nothing anywhere. A Content-Security-Policy in index.html blocks every request to other sites.

## Use on iPhone

Open the web address in Safari, tap Share, then Add to Home Screen. Open it once while online; after that it works with no internet.

## Run it yourself (offline zip)

The files are plain HTML, CSS and JavaScript. No build step, nothing to install.

- On a computer: open `index.html` in Chrome, Edge or Safari. To also get the offline cache and install-to-home-screen, serve the folder, for example `python3 -m http.server 8080` and open http://localhost:8080.
- To install on an iPhone you need to serve the folder from any web address that uses https (any static file host works).

Back up regularly with More, then Export JSON. Clearing Safari website data erases the app's data.

## Files

```
index.html  sw.js  manifest.webmanifest
css/styles.css  js/app.js  icons/
```

## PNG icons in this repository

The four PNG icons are stored as base64 text in `icons/png.b64.json`. Run `python3 icons/decode-pngs.py` once to create the PNG files before hosting (the offline zip already contains them).
