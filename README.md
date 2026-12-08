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

The `FILUNE-JUDGMENT-LAB` folder at the repository root is the source for the reading documents.
The approved manuscripts, expert originals, excerpt anchors, and day-pillar content
are held locally. Restore them from authorized copies before running a local sync
or a trial that uses those files.

## Japanese municipality data

`src/data/japanMunicipalities.json` contains prefecture and municipality representative coordinates derived from [Geolonia japanese-addresses-v2](https://github.com/geolonia/japanese-addresses-v2). The data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and is based on the Japan Digital Agency Address Base Registry.

## Korean region and municipality data

`src/data/koreaLocations.json` contains Korean region and municipality representative coordinates derived from the South Korea extract published by [GeoNames](https://www.geonames.org/export/). GeoNames data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source names are retained as aliases, and Hangul alternate names are used for Korean display names where available.
