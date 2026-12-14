# LKS Web Sesi 1

Four small, intentionally vulnerable web challenges for a local CTF training lab.

## Required environment variables

Set these in the Vercel project before deploying. The application does not contain fallback flags.

- `FLAG_SQLI`
- `FLAG_CMDI`
- `FLAG_LFI`
- `FLAG_IDOR`

Use a different value for each variable. Redeploy after changing the variables so the new values are active.

## Deployment

Import this repository into Vercel or deploy it with the Vercel CLI. The project uses Node.js 24 and routes challenge paths through `api/index.js`.

The answer key `WRITEUP_PANITIA.md` is intentionally excluded from this repository and from Vercel deployments. The matching URL returns 404.

Challenge statements and hints are in `SOAL_CTFd.md`.
