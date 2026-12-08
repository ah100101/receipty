# Security Policy

## Reporting a Vulnerability

Please report security vulnerabilities privately using [GitHub Private Vulnerability Reporting](https://github.com/ah100101/receipty/security/advisories/new) instead of opening a public issue.

Include steps to reproduce, the affected component (web app, agent service, MCP/REST API, or ESP32 firmware), and any proof-of-concept details.

## Scope Notes

- Each self-hosted deployment owns its own database, Blob store, secrets, and Vercel Firewall / rate-limiting rules.
- The shared ESP32-S3 firmware stores its device signing key in ordinary flash without Secure Boot or Flash Encryption so boards stay erasable and reflashes remain open; physical flash extraction is an explicit, documented trade-off in [docs/hosted-access.md](docs/hosted-access.md).
