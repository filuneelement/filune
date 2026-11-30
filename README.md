# Filune

A React application built with Vite and TypeScript.

## Getting started

```sh
npm install
npm run dev
```

Create a production build with `npm run build`.

## Paid hybrid reading

`npm run build` builds the Vite app and the Cloudflare Pages server entry at `dist/_worker.js`.
Deploy the existing Pages project with its `dist` output and add these server bindings:

- `FILUNE_READINGS` connects to D1. Apply `migrations/0001_paid_readings.sql` to that database.
- `FILUNE_PURCHASES` connects to the trusted purchase/authentication service. Its private `GET /internal/entitlements/{purchaseId}` endpoint must authenticate the forwarded session cookie or authorization header, check ownership and paid status, and return `{ purchaseId, ownerId, product: "single-premium", paid: true, input }`. The input is the server-locked purchase snapshot with `birth`, `locale`, `referenceTime`, and optional `monthlyWindowStart`, `customerContext`, `eventContext` and `confirmedGoals`. Return 401, 403 or 404 for unauthorized requests. This repository has no payment completion service to register the binding against.
- Set the server secret `OPENAI_API_KEY` and the variable `FILUNE_READING_MODEL` to an enabled model with Responses JSON Schema support. `FILUNE_READING_PROVIDER` defaults to `openai`. Set `FILUNE_READING_INPUT_USD_PER_MILLION`, `FILUNE_READING_CACHED_INPUT_USD_PER_MILLION` and `FILUNE_READING_OUTPUT_USD_PER_MILLION` to track estimated API spend.

Direct a verified buyer to `/paid-reading/{purchaseId}`. The page reads published results with GET and requests generation with POST. Keep the generation request open while the provider runs. The job lease prevents a second request from generating the same purchase concurrently. An interrupted lease becomes retryable after twelve minutes, up to three claimed runs per purchase.

Run `npm run verify:hybrid-reading -- --write` with Node 22.13+ to exercise the Mock provider and SQLite using the D1 schema. The resulting review artifacts are under `artifacts/hybrid/`. Mock token usage is zero and the generated text is a mechanical fixture.

With the API settings available in the server environment, run `node scripts/generate-hybrid-review.mjs path/to/input.json` to generate a private review bundle from a local `PaidReadingInput` snapshot.

For the Korean 1985 specified-pillar review, first run the offline verifier with `--write`, then run:

```sh
node scripts/generate-hybrid-review.mjs --specified-evidence artifacts/hybrid/1985-specified.review-evidence.json
```

The second command makes billable requests. Set `OPENAI_API_KEY` through the local process secret environment and set `FILUNE_READING_MODEL` to an enabled Responses model that supports strict JSON Schema and the measured input size. The specified-pillar mode generates private review files under `artifacts/hybrid/live-*/`. Its period bounds are synthetic and the review must omit dates. Use the normal BirthInput command for calendar-based review.

The offline verifier writes `request-sizes.dry-run.json` with measured UTF-8 HTTP body sizes using the same encoder as the provider. The review measurement uses a Mock draft, so live review size depends on the generated manuscript. `FILUNE_READING_MAX_REQUEST_BYTES` sets the per-call request limit and defaults to 2,000,000 bytes. Each run allows two drafts and up to two semantic reviews, with output caps of 24,000 and 6,000 tokens per respective call. Account input limits, actual token usage and cost still depend on the configured model and its rates.

## Japanese municipality data

`src/data/japanMunicipalities.json` contains prefecture and municipality representative coordinates derived from [Geolonia japanese-addresses-v2](https://github.com/geolonia/japanese-addresses-v2). The data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and is based on the Japan Digital Agency Address Base Registry.

## Korean region and municipality data

`src/data/koreaLocations.json` contains Korean region and municipality representative coordinates derived from the South Korea extract published by [GeoNames](https://www.geonames.org/export/). GeoNames data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source names are retained as aliases, and Hangul alternate names are used for Korean display names where available.
