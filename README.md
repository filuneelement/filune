# Filune

A React application built with Vite and TypeScript.

## Getting started

```sh
npm install
npm run dev
```

Create a production build with `npm run build`.

## Fixed manuscripts

Keep the approved source text in the language folders under `FILUNE-JUDGMENT-LAB/`.
Each language has `day-pillars/` for personal readings and
`compatibility/{lovers,friends,workplace}/` for compatibility readings.
Within each compatibility folder, designate the approved `day-pairs.md` and
`month-branches.md`. The day file covers all 1,830 unordered day-pillar pairs.
The month file includes the 78-key insertion table and the 39 customer-facing
sections. Use `생략`, `omit`, or `省略` for a month pair with no section.
Working batches and older copies can keep their current filenames while they
are being reviewed. The import accepts UTF-8 or BOM-marked UTF-16.

Run `npm run prepare:manuscripts` to create `fixed-manuscripts.private.sql`. The
import includes personal manuscripts and each compatibility collection with both
approved files present. It reports compatibility collections still awaiting files.
Apply the readings migrations, including `0003_fixed_manuscripts.sql`, and load
the generated SQL into the private `FILUNE_READINGS` database using the approved
deployment process. The SQL activates the version after loading its rows. Keep
the SQL and manuscript sources outside `dist`.

New personal and compatibility readings both use `POST /api/reading`. The API
checks availability, and the browser then opens the ad through
`window.filuneReadingAd.show(kind, locale)`. Connect this adapter to the selected
ad platform. It resolves with the ad completion proof, or `null` if the session
was closed before completion. The private `FILUNE_ADS` binding checks and consumes
the completion proof for that reading type at `POST /internal/completed-reading`.
A successful verification returns `{"completed":true}`. The binding receives
the reading type, proof, and browser session cookie. Birth information stays in
the FILUNE reading API. The API returns the manuscript after successful ad
verification.

`GET /api/paid-reading/{purchaseId}` retains read-only access to previously
published purchases through `FILUNE_PURCHASES`.

Run `npm run verify:manuscripts` with the local corpus to check parsing, ad
verification, the free reading flow, and legacy result access against local
SQLite. The retired GPT/Claude materials and source snapshots are in the local
`FILUNE-LEGACY-READING.private/` archive.

## Japanese municipality data

`src/data/japanMunicipalities.json` contains prefecture and municipality representative coordinates derived from [Geolonia japanese-addresses-v2](https://github.com/geolonia/japanese-addresses-v2). The data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and is based on the Japan Digital Agency Address Base Registry.

## Korean region and municipality data

`src/data/koreaLocations.json` contains Korean region and municipality representative coordinates derived from the South Korea extract published by [GeoNames](https://www.geonames.org/export/). GeoNames data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source names are retained as aliases, and Hangul alternate names are used for Korean display names where available.
