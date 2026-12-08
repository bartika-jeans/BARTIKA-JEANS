# Audit notes

## Which GitHub token pushes where

- The shop's repo, `bartikajeansbartikastore-arch/BARTIKA-JEANS`, takes the vault entry
  `github-bartika-account-bb4895`. It authenticates as the shop account. This is the primary.
- The personal mirror `mohamedalaa7785-afk/BARTIKA-JEANS` was deleted on the owner's explicit
  instruction after the shop repo was verified (fresh clone, gate passed, all tags, release with
  three assets). The shop repo is the only Bartika repo now; there is no backup mirror.
- Two other Bartika tokens answer "Your account is suspended" and belong to a different account,
  not the shop's. Do not use them for this repo.
- If a tag push is refused with "missing necessary objects" after a plain branch push, push again
  with `--tags`; the tag lands cleanly and nothing needs rewriting.

## Where things live that are easy to guess wrong

- The credit limit is on `customer_credit_accounts.credit_limit`, not on `customers`.
- Loyalty settings are `store_settings.loyalty_points_per_100` (earning) and `loyalty_point_value`
  (spending). Both are 0.00, so the programme is off; see `docs/loyalty-till-switch-on.md`.
