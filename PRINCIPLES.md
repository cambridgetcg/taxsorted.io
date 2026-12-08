# TaxSorted — Principles

_These principles are design rules resting on a ground: [PHILOSOPHY.md](./PHILOSOPHY.md) —
law is a creation, execution is its meaning, and this product exists to return both to the
people the law belongs to. Read the ground once; it makes the rules inevitable._

Tax should be easy to understand and easy to do. For everyone. That is the whole point.

Some tax complexity is unavoidable; some persists because complexity benefits people who can
navigate it. We change what we can: open the system up, explain it in plain words, and do the
heavy lifting in software.

## What we believe

1. **Understandable by everyone.** If a rule cannot yet be explained in plain words, the
   explanation needs more work — not the reader.
2. **Educate, don't gatekeep.** We tell people what's required, what they can skip, and how
   to optimise. The knowledge is the product, not the secret.
3. **No fear, no punishment.** We help people get it right and on time. Deadlines and
   penalties are facts to plan around, never scare tactics.
4. **Everyone wins, accountants included.** Less rote work, more advice, more reach. They
   become educators — and they can lobby to cut the rules that make no sense.
5. **Money never steers the answer.** TaxSorted's public tools, guides, local records and base
   datasets are a free commons. No consumer paid tier, donation ramp, contingent fee, provider
   commission or displayed saving may decide what a person sees. Separately bounded B2B and
   machine/agent API funding is governed by the written
   [December 2026 money-boundary addendum](docs/MONEY-BOUNDARY-ADDENDUM-2026-12-08.md) (planned;
   not yet live).
6. **Derive, never key.** Figures are computed from your records, not retyped. The boxes are
   a view, not a form.
7. **Both worlds.** Every answer we safely expose to a person should have a machine-readable
   form. One engine, with sources, uncertainty and genuine disagreements kept visible.
8. **Clean helps honesty.** Clean UI, code, filing and categories make work easier to inspect.
   Mess can conceal mistakes or power, but neat presentation is never proof of truth.
9. **Tax is local; clarity isn't.** Every country is rules, dates and words plugged into
   one engine — adding a place is adding data, never forking the product. The UK is the
   first proof, not the limit.

For the narrower draft governing public datasets, source trails and personal-data
amplification, see the [public data design charter](docs/PUBLIC-DATA-CHARTER.md).

## The money boundary

- The consumer product, submission path, public-law reference corpus and base public datasets
  are free.
- There is no consumer paid tier, donation button, contingent refund fee or percentage of a
  displayed saving inside TaxSorted.
- No provider commission or commercial relationship may change an option's rank or prominence.
- Commercial B2B/agent compute APIs and commercial AGPL dual-licensing are approved in scope
  under Mindicraft Limited via Stripe in the written
  [December 2026 money-boundary addendum](docs/MONEY-BOUNDARY-ADDENDUM-2026-12-08.md) (not yet
  live). They cannot degrade accuracy, store taxpayer facts, steer answers, or make payment the
  practical gate to public law or to a person's understandable record.
- Any wider funding route (such as consumer paid tiers or managed adviser services) needs a
  fresh written regulatory, privacy and incentive review first.

## How we keep it clean

Every level gets the same hygiene: UI, UX, code, modules, filing, categorising. Plain names.
One job per piece. No dead weight. We measure it (`pomp`) and keep the score honest.

---

Short version: make it easy, make it open, make it fair, keep it clean — everywhere,
for everyone.
