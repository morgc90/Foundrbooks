# FoundrBooks

The website and AI tools for [FoundrBooks](https://foundrbooks.com), an accounting practice for founders,
SaaS companies and online stores in Ireland and the UK. Built by Morgan Cashin ACA, using Claude Code.

## The tools

| | What it does |
|---|---|
| [**Invoice checker**](https://foundrbooks.com/invoices) | Reads supplier invoices and blocks duplicates, changed bank details, wrong totals and overbilled orders. A person approves the rest. |
| [**AI Analyst**](https://foundrbooks.com/analyst) | Turns a bank export into burn, runway and a 24-month forecast, then drafts the board pack. |
| **Tax assistant** | Answers Irish and UK tax and company questions from reviewed reference material. |

## The idea behind them

**Language models read and write. Ordinary code does the arithmetic.**

- The Analyst's figures are computed in [`src/analyst/finance.js`](src/analyst/finance.js). The model gets the finished
  numbers and is told not to calculate new ones.
- The invoice reader copies what is printed. [`src/invoices/checks.js`](src/invoices/checks.js) adds it up, and blocks
  any total, invoice number or IBAN that doesn't appear in the PDF's own text. An invented figure is stopped even if it adds up.
- Some invoice problems can't be waved through. A block has to be fixed; a warning needs a written reason.
- Files stay in the browser. The Analyst sends the model a summary and the largest recent payments. The invoice checker
  sends the invoice's text. Neither is stored by this site.

## How it's built

- **React 18** (Create React App), deployed on **Vercel**
- **Serverless functions** in `api/` for the Anthropic API and Stripe Checkout
- **Build-time prerendering** in `scripts/prerender.mjs`, so each page ships as real HTML with its own metadata

```
api/            chat, analyst, invoice (Anthropic) and checkout, merch-checkout (Stripe)
scripts/        prerendering, pdf.js copy, image generation
src/analyst/    finance engine, chart and demo data
src/invoices/   invoice checks, PDF text reader, demo inbox and tests
src/pages/      one file per page
src/seo.js      title, description and structured data for every route
```

## Run it

```bash
npm install
npm start                # the site, without the API functions
npm test
npm run build            # production build and prerender
```

Use `vercel dev` to run the API functions too. They need:

| Variable | Used for |
|---|---|
| `ANTHROPIC_API_KEY` | All three AI tools |
| `ANTHROPIC_MODEL`, `ANALYST_MODEL`, `INVOICE_MODEL` | Optional model overrides |
| `CHAT_HARD_LIMIT`, `ANALYST_HARD_LIMIT`, `INVOICE_HARD_LIMIT` | Optional daily limits per visitor |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_URL` | Subscriptions and the shop |

## Review after every Budget

- Employer PRSI and NIC rates: `EMPLOYER_ON_COST` in `src/analyst/finance.js`
- VAT rates: `VAT_RATES` in `src/invoices/checks.js`
- Tax figures and deadlines: `KNOWLEDGE` in `api/chat.js`

## Known limits

- The invoice checker doesn't read scans or credit notes, and nothing is saved between visits.
- Visitor limits are held in memory per server instance, so they slow abuse down rather than prevent it.
- Both tools are in beta and hidden from search engines (`noindex` in `src/seo.js`).
