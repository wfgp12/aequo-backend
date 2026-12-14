# Acceptance criteria — <module number and name>

Each file in this folder covers one WBS module (for example `05-cards.md`). They are written by the tester agent from the Requirements Specification and the ADRs, and only turn into tests once the developer approves them. The tests use the criterion ID in their name, so you can go from the requirement to the test and back.

Status: Draft | Approved (date)

## RF-xx — <short description of the requirement>

### CA-RFxx-01 — <behavior in a few words>

- **Given** <the initial state: what exists, whose it is, with which values>
- **When** <the action: endpoint or method, with the concrete data>
- **Then** <the observable result: HTTP code, returned values, stored documents>

> Pending decision: <only if the rule is not defined in the FRs or the ADRs>

---

## Example (RF-27, cards module)

### CA-RF27-01 — Installment with the equivalent monthly rate

- **Given** a user's card with an E.A. rate of 29,21 %
- **When** they register a purchase of $1.254.700 in 12 installments
- **Then** the estimated installment is $119.802,13 (monthly rate `(1 + 0,2921)^(1/12) − 1`) and the month of the last payment is 11 months after the first

### CA-RF27-02 — A single interest-free installment

- **Given** a card with `interestFreeSingleInstallment` turned on and an E.A. rate of 29,21 %
- **When** they register a purchase of $80.000 in 1 installment
- **Then** the installment is $80.000 and the interest is $0

### CA-RF27-03 — A rate change does not recompute earlier purchases (RF-25)

- **Given** a purchase registered with the 29,21 % rate
- **When** the user changes the card's rate to 31 %
- **Then** the earlier purchase keeps its installment and `appliedEffectiveAnnualRate` stays at 29,21 %, and only new purchases use 31 %

### CA-RF27-04 — Purchase on another user's card

- **Given** a card that belongs to another user
- **When** the user tries to register a purchase on it
- **Then** they get 404 and no purchase is saved
