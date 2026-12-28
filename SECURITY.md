# Security

## Report a concern

Use **Security → Report a vulnerability** on GitHub if available. Otherwise, ask the maintainer for a private contact channel without posting details. Share the affected revision, impact and minimal steps to reproduce privately. Redact credentials, session cookies and private questions.

## Before hosting

- Keep Vite, preview and local model testing on loopback. For shared access use HTTPS, request limits and the [protected server](docs/implementation.md#password-protected-vercel-deployment). The shared password protects a deployment. Anyone with the repository can read the bundled data, videos and saved model outputs.
- Keep secrets outside the checkout. Supply them to the server at runtime. Any `VITE_` value can reach the browser. If a credential is exposed, revoke or rotate it immediately.
- Use trusted archives, indexes and model files. The app searches a fixed collection. Treat generated answers as unverified. Enabling [Microsoft Foundry](docs/foundry.md) sends questions and selected evidence to the configured resource.
- Review [storage and privacy](docs/implementation.md#operations-and-privacy) before using a shared device or deploying a fork.

## Dependency checks

Run `npm audit` and audit the locked Python runtime from the repository root.

```sh
mkdir -p artifacts
uv export --locked --no-dev --no-emit-project -o artifacts/requirements.txt >/dev/null
uvx pip-audit --disable-pip --require-hashes -r artifacts/requirements.txt
```

The December 2026 review found Python advisories for LiteLLM, NLTK, orjson and Pillow. GraphRAG 3.3.0 restricts compatible LiteLLM and NLTK versions. The audit listed no fixed releases for the other two packages. Flightpath does not run the LiteLLM proxy or accept file uploads. Recheck advisories and the affected code paths before wider deployment. Run `npm run verify` after any dependency changes.
