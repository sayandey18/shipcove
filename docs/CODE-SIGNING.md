# Code signing and the Windows SmartScreen warning

Shipcove's Windows installer is not signed. When someone downloads and runs it,
Microsoft Defender SmartScreen shows **"Windows protected your PC"** with
**Unknown publisher**, and they have to click **More info**, then **Run
anyway**. This page explains why, what the options are, and how to switch
signing on in the build once there is a certificate.

Prices and rules below were read from the vendors' own pages on 17 December
2026. Check them again before buying anything.

## Why the warning shows

SmartScreen warns about files that have no download *reputation* yet.
Reputation builds up as many people download and run a file without problems.

- **Unsigned files** start from zero every time. Each new Shipcove version is a
  new file, so each release would show the warning again.
- **Signed files** build reputation on the *certificate*. Once the certificate
  has a good name, new versions signed with it are trusted sooner, and the
  dialog names the publisher instead of "Unknown publisher".
- **EV certificates no longer skip the warning.** Microsoft says so in its own
  guidance; an EV certificate builds reputation the same way as a standard one.
- There is **no form to ask Microsoft to clear** the warning for a download.
  Reporting a false positive to Microsoft Security Intelligence is for files
  that were wrongly flagged as malware, not for a new app with no reputation.

Source: [Microsoft: SmartScreen reputation for Windows app developers](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

## The options

| Option | Cost | Removes the warning? | Notes |
|---|---|---|---|
| Stay unsigned | Free | No, never | Users click **More info → Run anyway** for every version. This is how Shipcove ships today. |
| **Microsoft Store** (MSIX package) | Free (no registration fee for individual or company developer accounts) | Yes: apps installed from the Store don't get SmartScreen download warnings | Microsoft signs the MSIX package for free. Win32 and Electron apps are allowed. Needs a Store listing, a privacy policy and Store review, and the packaged app has to be tested (MSIX installs into a protected folder, which may affect where Shipcove keeps its data). |
| **OV code-signing certificate** | About $129 a year (SSL.com, 1 year; less per year for 2–3 years), plus a hardware key (about $379 once) **or** cloud signing (about $20 a month for 20 signatures; each build signs 3 files) | Not at once. The publisher name shows straight away and the warning fades as the certificate builds reputation, usually over weeks | Since 2023 the private key must live on a hardware token or in a cloud signing service, so a plain certificate file is no longer sold. Sign every release with the same certificate. |
| EV code-signing certificate | From about $100 a month with cloud signing (SSL.com eSigner) | Not at once (no longer special) | Costs more than OV for no SmartScreen benefit. Not recommended. |
| Microsoft Artifact Signing (formerly Trusted Signing) | From $9.99 a month, plus an Azure subscription | Same as OV: reputation builds over time | Cheapest signing, but public-trust certificates are only for **organisations** in the US, Canada, the EU, the UK, Australia, New Zealand, Japan, South Korea, Singapore, Switzerland, Norway and Israel, and for **individuals** in the US and Canada only. It is not open to a business or a person in India today. |

Sources:
[SmartScreen reputation](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation),
[Artifact Signing quickstart (eligibility)](https://learn.microsoft.com/azure/artifact-signing/quickstart),
[Artifact Signing pricing](https://azure.microsoft.com/pricing/details/artifact-signing/),
[Free Microsoft Store registration for individual developers](https://blogs.windows.com/windowsdeveloper/2025/09/10/free-developer-registration-for-individual-developers-on-microsoft-store/),
[Free registration for company developers](https://learn.microsoft.com/windows/apps/publish/whats-new-company-developer),
[SSL.com OV code signing](https://www.ssl.com/products/software-integrity/code-signing/ov/),
[SSL.com eSigner pricing](https://www.ssl.com/guide/esigner-pricing-for-code-signing/).

## Recommendation

1. **Free, and removes the warning: the Microsoft Store.** Register a
   developer account (free for a person or a company), package Shipcove as MSIX and publish it there.
   This needs its own piece of work: an MSIX build target, a test of the
   packaged app (data folder, plugin ZIP, updates) and a Store listing.
2. **Paid, for the download from GitHub: an OV certificate.** About $129 a year
   plus key storage. The dialog then shows the publisher's name, and the
   warning goes away once enough people have installed signed versions.
   Buy it in the name that should appear as the publisher (a business or a
   person), and sign every release with it.
3. Skip EV: it costs more and no longer skips SmartScreen.
4. Until one of these is in place, keep telling users to click **More info →
   Run anyway** (the release notes and [SETUP.md](SETUP.md) already do).

## Switching signing on in the build

The build is ready for a certificate but signs nothing until you turn it on.
`installer/build-win.mjs` reads two environment variables:

| Variable | What it is |
|---|---|
| `SHIPCOVE_SIGN_COMMAND` | A command that signs one file. Put `{file}` where the file's path goes; the build runs the command once for `Shipcove.exe`, the uninstaller and the installer. |
| `SHIPCOVE_SIGN_PUBLISHER` | The exact name on the certificate (its subject's common name). Required when `SHIPCOVE_SIGN_COMMAND` is set. |

When `SHIPCOVE_SIGN_COMMAND` is not set (the default, and in CI today), the build
prints "Code signing is off" and nothing changes. When it is set, the build
adds electron-builder's signing hook (`installer/scripts/sign-win.cjs`) and
fails if any file fails to sign.

Keep passwords and keys out of the command itself: have the command read them
from environment variables or a credential store. The hook only ever prints
the name of the file it signs, never the command.

Examples (Windows, run in the same shell before `node installer/build-win.mjs`):

```bat
:: Certificate on a hardware token, using Microsoft's signtool
set SHIPCOVE_SIGN_PUBLISHER=Your Name or Company
set SHIPCOVE_SIGN_COMMAND=signtool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /n "%SHIPCOVE_SIGN_PUBLISHER%" {file}
```

```bat
:: SSL.com eSigner cloud signing with its CodeSignTool (credentials in env vars)
set SHIPCOVE_SIGN_COMMAND=CodeSignTool sign -username=%ES_USERNAME% -password=%ES_PASSWORD% -credential_id=%ES_CREDENTIAL_ID% -totp_secret=%ES_TOTP_SECRET% -input_file_path={file} -override=true
```

Always timestamp signatures (`/tr` above), so they stay valid after the
certificate expires.

Releases are built by CI, not on a laptop (see
`.claude/skills/cut-release/SKILL.md`). To sign releases, the Windows
installer job in `.github/workflows/ci.yml` would also need the signing tool
and the secrets added as GitHub Actions secrets. That is a separate change, to
make once a certificate exists.
