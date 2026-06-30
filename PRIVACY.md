# Privacy Notice, Mnemosyne

This notice describes what data `@takk/mnemosyne` processes when you install
and run it. Mnemosyne is an npm library and CLI that runs entirely inside your
own process and infrastructure. The author (David C Cavalcante) hosts no
service, sees no traffic, and collects no telemetry.

Last updated: **2026-06-29**.

---

## 1. What Mnemosyne is, and isn't

Mnemosyne is a library you install and run in your own environment. There is
**no Mnemosyne cloud**, no account, no sign-up. The author does not host any
endpoint that your installation talks to. Mnemosyne itself makes **no outbound
network calls**: it is memory logic over a store you provide. Memory lives in
**your** store (in-memory, edge key-value, or a Node file on **your** disk), and
its handling is governed by your own infrastructure, not by Mnemosyne.

---

## 2. Data Mnemosyne processes (in your process)

### 2.1 Memory records (in your store)

You write memory records (a key, a value, optional tags such as masking and
residency) and read them back. Mnemosyne holds in process memory only the
records you supply and the derived structures it builds (the deterministic
256-dimensional identity, the masked projections, the access-log entries). It
does not hold any credentials; the store you inject owns its own access, never
Mnemosyne.

### 2.2 What crosses a boundary (via your store)

When a record is persisted, it is handed to **your** store, which writes it to
the medium **you** chose. That data is yours: it flows from your process to the
store you configured, under your control. Before a record crosses a boundary you
can apply field-level masking (redact, hash, partial) and residency tagging, so
sensitive memory is protected first. Mnemosyne neither proxies nor observes the
store's traffic; it only receives the record your store returns.

### 2.3 In-memory state (default)

By default the memory state lives only in process memory and is discarded on
exit. It can be exported as a portable JSON snapshot and restored from one,
entirely under your control. A snapshot contains only the records you stored and
the scalar configuration.

### 2.4 File-backed store (only if you use the node entry)

If you use the file-backed store from `@takk/mnemosyne/node`, Mnemosyne reads and
writes the JSON files you point it at on your disk. It writes only the records you
chose to persist, to the path you gave it.

**No secrets.** The records Mnemosyne processes contain no credentials, because
those live only in the store you inject. A saved memory file contains the records
you wrote; treat it according to your own threat model, a typical project simply
adds it to `.gitignore`.

### 2.5 Access log (only if you enable it)

If you seal reads and writes into a signed access log, each access is appended to
a tamper-evident, Ed25519-signed and SHA-256-chained record. The payload carries
only what you seal. Do not place secrets in any value you log. The log can be
sealed and verified locally; it is never transmitted anywhere.

---

## 3. Data Mnemosyne does NOT collect

- **No telemetry to the author.** Mnemosyne makes zero outbound network calls to
  the author's infrastructure. Nothing leaves your process except the reads and
  writes your own store makes to its own medium.
- **No credentials.** Store access lives in the store you inject, never in
  Mnemosyne.
- **No analytics.** No usage statistics, no error reporting, no fingerprinting.
- **No third-party SDK that phones home.** Mnemosyne has zero required runtime
  dependencies. Every `@takk` sibling is an optional peer you install explicitly.

---

## 4. GDPR, LGPD, and EU AI Act posture

Mnemosyne runs on infrastructure you control, which is precisely the property
that lets it serve operators a closed, region-locked endpoint cannot. It holds
the records you write and the structures it derives from them, all **your** data
under **your** control. Any personal data inside a record is governed by your own
privacy program: Mnemosyne neither persists it beyond your store nor transmits it
anywhere.

For operators in scope of **GDPR**, **LGPD**, or the **EU AI Act**:

- **Sovereignty**: the memory lives in your process, in your store, on your
  infrastructure; no third party sits in the middle of every read or write.
- **Minimisation**: Mnemosyne holds only what you write, and no credentials.
  Field-level masking and residency tagging let you reduce what is stored or
  where it may travel.
- **Right to erasure**: discard the in-memory state or delete the saved memory
  files to remove all retained state.
- **Portability**: a snapshot and a saved memory file are plain JSON, portable by
  construction.

If a record you store contains personal data, that flow is governed by your own
privacy program and your store's terms, not by Mnemosyne.

---

## 5. Security disclosure

See [`SECURITY.md`](./SECURITY.md) for vulnerability reports and the threat
model. The author can be reached at **davcavalcante@proton.me** (preferred) or
**say@takk.ag** (Takk relay) with the `[SECURITY]` prefix.

---

## 6. Children

Mnemosyne is developer infrastructure with no user-facing surface and no
features directed at children. It is not intended for direct use by children
under 13.

---

## 7. Changes to this notice

This file is versioned in git alongside the code. Material changes are announced
in [`CHANGELOG.md`](./CHANGELOG.md) and in the next release notes on GitHub.

---

## 8. Contact

- General (author): **davcavalcante@proton.me**
- Takk relay: **say@takk.ag**
- LinkedIn: <https://linkedin.com/in/hellodav>
- Security: **davcavalcante@proton.me** (or **say@takk.ag**) with the
  `[SECURITY]` prefix (see [`SECURITY.md`](./SECURITY.md)).
