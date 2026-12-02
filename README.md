# Filune

A React application built with Vite and TypeScript.

## Getting started

```sh
npm install
npm run dev
```

Create a production build with `npm run build`.

## Router reading service

The Worker handles GET and POST at `/api/paid-reading/{purchaseId}`. Use
`/paid-reading/{purchaseId}` for the result page. The Worker authenticates the
purchase before retrieving or generating a result. Existing published records
retain their current format. The generation lease and retry limit continue
to apply to each purchase.

- `FILUNE_READINGS` is the D1 binding for the existing migration.
- `FILUNE_PURCHASES` is the trusted entitlement binding. It must return the paid
  product, owner, purchase ID, and server-locked input. Use `single-premium`
  with `birth`, `locale`, and `referenceTime`, or `compatibility` with both
  births under `first.birth` and `second.birth`, locale, reference time, and
  optional relationship status.
- Set the key via the server secret and configure `FILUNE_READING_MODEL` with
  Responses JSON Schema support and capacity for the actual request and output.
  The transport byte cap is configurable with `FILUNE_READING_MAX_REQUEST_BYTES`.

Run `npm run verify:router-reading` with SQLite-enabled Node to assemble both
requests offline and exercise entitlement, lease, publication and reread using
a fake provider. Synthetic wire requests are under `artifacts/review/router-direct/`.

### Local staged reading in Codex

Give the current Codex session the customer input once and ask it to complete
the local reading workflow. Run `node scripts/router-reading-workflow.mjs start
INPUT NEW_DIRECTORY` from this repository. The input accepts the production
`{ birth, locale, referenceTime? }` shape, or `{ date, time, gender, city, locale }`
with a Korean city name and the canonical date and time shapes. This local
personal workflow uses `locale: "ko"`. Omit
`referenceTime` to use the execution time.

The session follows the stage returned by `node scripts/router-reading-workflow.mjs
next DIRECTORY`. Read the indicated router and authority files, locate the
relevant passages through the source index, and fetch them with `node
scripts/router-reading-workflow.mjs source DIRECTORY STAGE S01 FIRST_LINE LAST_LINE`.
The command prints real source with context and records the lines read. Write
the indicated Markdown artifact with the named sections, then run `next` again.
For R13, use each returned period ID as a level-two heading and write each
requested field as an ordinary Markdown bullet. Resolve omissions in the owning
stage, then use `04-outline.md` to connect the person's central story and the
change in their luck periods. Give each chapter its own concrete conclusion
from the analysis before drafting. Record repeated or generic passages removed
or reworked in the R17 reconciliation in
`04-review.md`. Continue in the same Codex turn until the driver returns
`complete`; intermediate stage commands require no customer input. Use
`node scripts/router-reading-workflow.mjs manuscript DIRECTORY` to export the
completed seven chapters in the existing customer response format.

The driver checks coverage and source receipts. The current Codex session owns
the reading and the review of its conclusions. Private runs are local artifacts.
The driver starts no additional model and makes no API request.

## Japanese municipality data

`src/data/japanMunicipalities.json` contains prefecture and municipality representative coordinates derived from [Geolonia japanese-addresses-v2](https://github.com/geolonia/japanese-addresses-v2). The data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and is based on the Japan Digital Agency Address Base Registry.

## Korean region and municipality data

`src/data/koreaLocations.json` contains Korean region and municipality representative coordinates derived from the South Korea extract published by [GeoNames](https://www.geonames.org/export/). GeoNames data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source names are retained as aliases, and Hangul alternate names are used for Korean display names where available.
