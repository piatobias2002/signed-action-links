# signed-action-links

![signed-action-links](docs/social-preview.png)

[![tests](https://github.com/piatobias2002/signed-action-links/actions/workflows/test.yml/badge.svg)](https://github.com/piatobias2002/signed-action-links/actions/workflows/test.yml) ![license](https://img.shields.io/badge/license-MIT-c4b5fd) ![dependencies](https://img.shields.io/badge/dependencies-none-c4b5fd)

One-click Approve and Decline buttons inside an email, for Google Apps Script, that cannot be guessed, edited or triggered by an email scanner.

## Why

An owner should be able to approve a payment or confirm a booking from their phone without opening an admin. Plain links are dangerous: anyone who sees one can change it, and company email scanners open every link automatically. This is the pattern behind the payment approvals and booking confirmations of Tobias Tutorial Center.

## How it works

```mermaid
flowchart LR
  A[Email link<br/>signed with HMAC] -->|GET: scanners stop here| B[Confirm page<br/>nothing changes]
  B -->|button: POST| C{Signature valid?}
  C -->|no| D[Link not valid]
  C -->|yes| E[Lock + re-read]
  E -->|still pending| F[Action runs once]
  E -->|already done| G[Nothing changed]
```

- Each link carries an HMAC-SHA256 signature of `action:id`, made with a secret that lives only in Script properties.
- Opening a link never changes anything. Only the button on the confirm page acts.
- The record is re-read inside a lock, so two clicks (or two people) can never both act.

## Edge cases handled

- Email security scanners opening the link: they see the confirm page; nothing happens.
- An edited id, an edited action or a made-up signature: "This link is not valid".
- A second press, or an old email: "Already approved", nothing changed.
- Text from the record (names, notes) is HTML-escaped on the page.
- The secret is created automatically on first use and never shown.

## Tests

```
node test/run.js
```
9 checks: scanner-safe GET, POST acts, no repeat, edited id, edited action, forged signature, unknown action, secret reuse, escaping.

## Setup

1. Add `src/Code.gs` and `src/Firestore.gs` (from apps-script-firestore).
2. Edit `ACTIONS` and `COLLECTION` for your records (each record needs a `status` of `pending`).
3. Deploy as a web app (Execute as: Me, Who has access: Anyone).
4. In your email, use `link_('approve', id)` for the button's address.

## Limits

Links do not expire on their own; an action is refused once the record is no longer pending. Add a date check in `handle_` if links must expire.

[Changelog](CHANGELOG.md) · MIT License · by [Josepia Tobias](https://josepiatobias.com), Systems Architect
