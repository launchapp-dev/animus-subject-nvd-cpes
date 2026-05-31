# animus-subject-nvd-cpes

NIST National Vulnerability Database CPE product dictionary subject backend for
Animus.

## Install

```bash
animus plugin install launchapp-dev/animus-subject-nvd-cpes --signature-policy strict
```

## Configuration

Required environment:

- `NVD_CPE_KEYWORD`

Optional environment:

- `NVD_CPE_API_URL` defaults to `https://services.nvd.nist.gov/rest/json/cpes/2.0`.
- `NVD_CPE_SEARCH_URL` defaults to `https://nvd.nist.gov/products/cpe/search/results`.
- `NVD_CPE_API_KEY` enables higher NVD API rate limits.
- `NVD_CPE_QUERY` applies a local text query to list calls.
- `NVD_CPE_LIMIT` caps list calls between 1 and 500 CPE products.

## Subject Kind

This plugin serves `nvd.cpe` subjects. Subject ids are shaped as:

```text
nvd.cpe:FEE7DC6B-6311-4D2D-BDEA-F1D2194E31A0
```

The plugin fetches NVD CPE 2.0 product dictionary records for a configured
keyword. CPE name ID, CPE 2.3 name, title, deprecation state, created and
modified timestamps, parsed vendor/product/version fields, references,
replacement CPEs, API URL, NVD search URL, and raw NVD metadata are preserved in
`custom`.
