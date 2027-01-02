# @fungi.computer/approvals

## 0.10.3

### Patch Changes

- Changes since 0.10.2:

  - fix: keep credit refusals truthful and explicitly retryable

- @fungi.computer/watchdog@0.6.1

## 0.10.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.6.0

## 0.10.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.5.3

## 0.10.0

### Minor Changes

- Changes since 0.9.0:

  - fix(credits): bind previews to approval authority and clarify costs
  - feat(credits): preview open approval ceilings in the credit bar

## 0.9.0

### Minor Changes

- Changes since 0.8.2:

  - feat(discord): let the owner have a followed channel answer by itself
  - feat(discord): make an approval show the question and always work or say why

## 0.8.2

### Patch Changes

- Changes since 0.8.1:

  - fix(approvals): say the price on the channel card and never below the charge
  - fix(approvals): show the exact price on a paid card and hold approve to it

## 0.8.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.5.2

## 0.8.0

### Minor Changes

- Changes since 0.7.3:

  - fix(approvals): show an app's grouped input on its card, in an order we set
  - feat(approvals): let an app say in plain words what its approval card asks

## 0.7.3

### Patch Changes

- Changes since 0.7.2:

  - fix(approvals): wait for work only the last ask started
  - fix(approvals): satisfy lint, types and API docs for waiting work
  - fix(approvals): close the review findings on waiting app work
  - fix(approvals): keep asking a pending app method until it settles

## 0.7.2

### Patch Changes

- Changes since 0.7.1:

  - fix(approvals): leave the standing decision out of an applied write's
    refusal
  - fix(approvals): say which decision stands to the slower answer
  - fix(approvals): drop an internal test name from the README

- Updated dependencies
  - @fungi.computer/watchdog@0.5.1

## 0.7.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.5.0

## 0.7.0

### Minor Changes

- Changes since 0.6.14:

  - fix(approvals): let a newer Grove work on a host from 0.163
  - fix(approvals): let pages from 0.163 read, approve and deny
  - feat(approvals): say the size of a request too long to show
  - fix(approvals): keep an agent's words and an answer's outcome exact
  - fix(parakeet): let the first click into Grove approve
  - fix(approvals): let whoever may give an app its always allow take it back
  - fix(approvals): approve and deny from the closed card and in Discord
  - feat(approvals): show the whole request above the message box
  - feat(approvals): bind every answer to what the person was shown

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.4.5

## 0.6.14

### Patch Changes

- Changes since 0.6.13:

  - perf(approvals): list open requests without reading every answered one

## 0.6.13

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.4.4

## 0.6.12

### Patch Changes

- Changes since 0.6.11:

  - fix(agents): preserve approval channel labels and origin proofs
  - fix(agent): preserve outside causes in replies and approval receipts
  - fix(agent): retain host provenance across durable work

## 0.6.11

### Patch Changes

- Changes since 0.6.10:

  - fix(approvals): distinguish lifecycle withdrawal from denial
  - fix(parakeet): include approval text in packed consumers
  - fix(approvals): show hidden characters in approval data
  - fix(approvals): explain unanswered calls ended by restart

## 0.6.10

### Patch Changes

- Changes since 0.6.9:

  - fix(approvals): distinguish interruption from denial in discord
  - fix(approvals): preserve interrupted approval outcomes

## 0.6.9

### Patch Changes

- @fungi.computer/watchdog@0.4.3

## 0.6.8

### Patch Changes

- Changes since 0.6.7:

  - fix(tooling): pack each package once for every stranger proof

- Updated dependencies
  - @fungi.computer/watchdog@0.4.2

## 0.6.7

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.4.1

## 0.6.6

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.4.0

## 0.6.5

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.9

## 0.6.4

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.8

## 0.6.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.7

## 0.6.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.6

## 0.6.1

### Patch Changes

- Changes since 0.6.0:

  - fix(oyster): print an approval subject on a public card only when an App
    wrote it
  - fix(approvals): cap App writes from a channel and skip the cap for
    policy-approved ones
  - fix(approvals): derive guidance and defer sqlite decoders
  - fix(approvals): release expired channel approval slots
  - fix(approvals): bound pending channel approvals and agent admission

- @fungi.computer/watchdog@0.2.5

## 0.6.0

### Minor Changes

- Changes since 0.5.5:

  - fix(approvals): required per-capability Full access decision, Oyster
    human-only
  - fix(approvals): truthful Full access, audit, human-only methods
  - feat(approvals): per-Agent Full access on Hub and Oyster

## 0.5.5

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.4

## 0.5.4

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.3

## 0.5.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.2

## 0.5.2

### Patch Changes

- Changes since 0.5.1:

  - fix(hub): register channel approvals atomically
  - fix(hub): cap open channel approvals per binding

## 0.5.1

### Patch Changes

- Changes since 0.5.0:

  - fix(approvals): attest origins and clarify grove review

## 0.5.0

### Minor Changes

- Changes since 0.4.4:

  - feat(agents): require a pinned approval for every App build
  - fix(approvals): migrate records and disclose complete reviewed input
  - feat(approvals): carry host action consequences on cards
  - feat(approvals): show bounded input fields on approval cards

## 0.4.4

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.1

## 0.4.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.2.0

## 0.4.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.1.9

## 0.4.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.1.8

## 0.4.0

### Minor Changes

- Changes since 0.3.0:

  - fix(approvals): hash the hold timer key and prove an old store opens
  - fix(hub): bound and always release a parked approval's hold
  - feat(hub): a parked approval holds the asking Session until it ends

## 0.3.0

### Minor Changes

- Changes since 0.2.9:

  - fix(hub): follow every command a parked card serves
  - fix(hub): withdraw parked cards by command, durably
  - feat(hub): park approvals until the person answers

## 0.2.9

### Patch Changes

- @fungi.computer/watchdog@0.1.7

## 0.2.8

### Patch Changes

- Changes since 0.2.7:

  - fix(approvals): treat a disable during a running write as uncertain
  - fix(approvals): align refusal guidance and preserve typed host verdicts
  - fix(approvals): keep certain App refusals terminal with their causes

## 0.2.7

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.1.6

## 0.2.6

### Patch Changes

- Changes since 0.2.5:

  - fix(inkcap): retain folder creation causes through refusal rows
  - fix(inkcap): preserve missing-folder writes and failed approval outcomes

## 0.2.5

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.1.5

## 0.2.4

### Patch Changes

- Changes since 0.2.3:

  - fix(approvals): align App display metadata with its catalog
  - fix(approvals): isolate waiting calls and name App write permissions
  - fix(hub): answer a waiting App write in its own call
  - fix(local): return approval outcomes in the originating tool call

- Updated dependencies
  - @fungi.computer/watchdog@0.1.4

## 0.2.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.1.3

## 0.2.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.1.2

## 0.2.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/watchdog@0.1.1

## 0.2.0

### Minor Changes

- Changes since 0.1.0:

  - fix(approvals): bound confirmation and refuse invalid noted approvals
  - feat(approvals): lead follow-up turns with human denial reason
  - feat(approval): carry bounded denial feedback and optional rule coverage

## 0.1.0

### Minor Changes

- Changes since 0.0.2:

  - feat(local): remember human-approved exec prefixes
  - feat(local): dispatch approved sandbox escapes once through ledger handoff
  - feat(local): stage sandbox escapes as approval records

## 0.0.2

### Patch Changes

- Initial public release of @fungi.computer/approvals.
- Updated dependencies
  - @fungi.computer/watchdog@0.1.0
