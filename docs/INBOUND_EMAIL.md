# Inbound email

Schema `v00.01.69` or later is required for Graph mailboxes, IMAP OAuth, and catalog requests from email. On an older database, apply `infra/postgres/migrations/v00.01.69__email_channel.sql` and set `DB_SCHEMA_VERSION` to `v00.01.69`.

Configure mailboxes under **Admin → Inbound Email**. POP3 is not supported.

## Mailboxes

- **IMAP** with a password credential (`user:password` or JSON `{ "username", "password" }`).
- **IMAP** with OAuth 2.0 (`config.auth = oauth2`). The credential JSON needs `client_id` and either a `refresh_token` or `client_secret`, plus `token_url` or `tenant_id`.
- **Microsoft Graph** (`protocol = graph`). Uses the same OAuth JSON. Application permissions typically use client credentials and `https://graph.microsoft.com/.default`. The mailbox address is the Graph user.

The first successful poll records a baseline and does not ingest historical mail. Later polls fetch only newer messages.

Private IMAP hosts must be listed in `NOVA_PRIVATE_HOST_ALLOWLIST`. Token and Graph requests use the public HTTP allow rules (no private or metadata hosts).

## Rules and requests

Rules run in `sort_order`. Actions are `create_incident`, `update_incident`, `create_request`, `update_request`, and `ignore`.

`create_request` needs a catalog item on the rule or the mailbox default, and a sender that matches an active user. Unknown senders fall back to an incident. If the mailbox has a default catalog item and no rule matches, unmatched mail from a known user creates a request.

A `create_*` rule that matches a mail already linked to a ticket updates that ticket instead of opening a duplicate.

## Follow-up

Replies update a ticket when the subject or body contains `INC#######` or `REQ#######`, or when `In-Reply-To` / `References` match a stored message. Quoted reply text is omitted from journal and request notes. Auto-replies and bounce messages are ignored.

Closed incidents and requests clone a new ticket on reply, matching the previous incident behaviour.
