# Stages 31 and 32: follow-ups

> Numbered "stages 27 and 28" while the work was being built; renumbered 31 and 32 when it was merged
> with `main`, which had meanwhile used stages 27 to 30. Old commit messages that say "Stage 27" or
> "Stage 28" followed by a letter or a word like email or people mean these documents.

Things the reviews of stages 31 (people and projects) and 32 (email) found and that were left on
purpose, and things to do when the server is deployed. Nothing here blocks use. The high and medium
findings of every review were fixed; these are the low ones and the accepted risks.

## Before the first deploy with other people

- **Mail.** Frontier must share a Docker network with the mail relay, and needs `SMTP_HOST` and
  `MAIL_FROM` (see the README). The haviv.pro domain needs its SPF and DKIM records published, or mail
  may land in spam. Mail was tested against a stand-in relay only, never the real one.
- **Google sign-on** is off until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. It was tested
  against a stand-in provider only.
- **The proxy's address.** The rate limits count by the address the proxy reports (`trustProxy` is
  on). If the proxy passes a client's own `X-Forwarded-For` through, the limits can be dodged.
- **Old server-side AI keys** are deleted on upgrade, with a notice to revoke them at the provider.
- **Every existing account starts with an unconfirmed address.** With mail on, each person sees
  "Confirm your email" until they press "Send a link" and open it.
- **Old comments** stay visible to writers and owners only until someone shares them. A comment the
  first owner wrote may be marked this way too; sharing it is one click.

## Accepted, and written down so nobody is surprised

- An address typed when joining by password or passkey is unconfirmed until its link is opened; an
  owner sees the "Unconfirmed" mark. Nothing is locked for it.
- A removed writer's request that was already running finishes its own write.
- A Google account whose address was verified long ago keeps `email_verified` for that address. It
  can take an address only from an account that let its own confirm link lapse.
- The compare screen asks before leaving with typed text, except for the browser's Back button.
- A push stopped by the 90-second timeout may still have reached the remote; the next fetch shows it.
- The open-comments badge counts open threads. There is no per-person "unread" count.
- Comments cannot be written or read offline.
- A device still running the app from before stage 31c opens `/join/<code>` as a not-found page until
  it takes the update.

## Low findings, settled (board card F-32, 2026-12-07)

Fixed:
- **Body-less requests from older browsers.** A changing request with no `Sec-Fetch-Site` is now
  judged by its `Origin`, or else its `Referer`: one from another origin is refused. Scripts and
  webhooks, which send neither, go on as before.
- **The log and percent-encoded parameter names.** `redactAddress` decodes each query parameter's
  name before matching it, so `%69nvite=` is redacted as surely as `invite=`.
- **The join page after a login whose accepting failed.** The reason is kept for the reload (in
  the tab's session storage, for that link only) and said on the page; a dead link still shows as one.
- **Deleting a project with unsent changes** has its browser test (`projects.spec.ts`).
- **The compared version for the old resolve request** is kept beside the draft
  (`drafts/<id>/compared.json`), so a restart between the compare and the resolve does not lose it.
- **Presence after a logout in another tab.** The page names the person it was set up for; the
  server announces nothing for a page of someone else (409) and the page stops its heartbeat, as it
  does on a 401.
- **`GET /entries` right after a keep-theirs resolve.** An unsaved change cleared while the entry is
  read reads as the saved entry, never as "no such draft".
- **The "address has been changed" notice** counts against the old address's mail allowance, as
  the "is being changed" one does.
- **Implicit TLS and STARTTLS** are tested against a stand-in relay that speaks TLS
  (`smtpTls.test.ts`): opportunistic STARTTLS upgrades, required STARTTLS and implicit TLS refuse a
  certificate nobody vouches for, and none never upgrades. A real relay is still the deploy check.

Checked and already right:
- **A waiting delete and someone else's saved rename.** Since 31d's rename following, the delete
  moves with the file and still deletes it; `sharedSaves.test.ts` now covers it.

Accepted, with the reason:
- **IndexedDB unavailable.** The queue then runs in memory and says so ("kept on this device" is not
  shown). Every browser Frontier supports has IndexedDB in private windows today; a localStorage
  copy of the queue would need its own cross-tab locking for a case that no longer occurs.
- **Members removed before former members were recorded** show Git's name on their old versions:
  who they were was never stored, so there is nothing to show instead.
- **A change of address set while mail was off** is the account's own and unconfirmed. With mail
  switched on, that person sees "Confirm your email" (above) and gets reset links once confirmed.

Flaky tests (their own board card, F-33):
- `graph/layout.test.ts` ("gives the same positions for the same input") times out under heavy
  machine load and passes alone.
- `keepgoing.spec.ts` "after Publish … goes away after ten seconds" and `reader.spec.ts` "outline"
  have each failed once under load and passed alone.
- `keepgoing.spec.ts` "p twice quickly makes one change" failed once in the last full run (478 passed).
  It passes when run one at a time (9 of 9) and fails now and then when the phone and desktop
  copies run together: both act as the same person on the same pin.
- Running one email spec several times in parallel collides on member names; a single run is fine.

## Choices made while building that the owner may want to change

- Only the admin can create projects.
- The custom OpenAI-compatible AI provider was removed with the move to device keys.
- AI keys stay on the device per person at logout; they are not wiped.
- A departed member's unsaved changes are kept for 30 days and come back if they rejoin.
- A clean merge still shows the compare screen when someone else saved first; the merged text is
  offered ready-made.
- Comment limits: 2000 characters, 300 open shared comments per entry, 200 open per person per
  project, 100 replies, 40 writes a minute.
- Mail limits per hour: 6 mails per recipient, 5 resends per account, 3 forgot-password requests per
  address, 10 per network address, 20 emailed invitations per person.
