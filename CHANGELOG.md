# Changelog

Version numbers follow the Zapier integration's own chain, which Zapier requires
to be contiguous: a push of `X.Y.Z` is rejected unless its immediate predecessor
already exists on the platform. `1.0.0` is therefore the first number this
integration can carry, and it contains everything built before registration.

## Unreleased

- Validate Invoice lists the code suggestion beliq attaches to some errors and
  warnings as fields of its own: **Hint Rejected Value**, **Hint Suggested
  Code**, **Hint Suggested Name** and **Hint Text**. beliq sends one when it
  recognises a rejected value, such as the unit short form `m2` on a BR-CL-23
  finding. beliq never changes the invoice: which code is right depends on what
  was sold.

## 1.0.6 - 2026-12-04

- A step that meets a beliq outage, a rate limit or a lost connection no
  longer fails once its own retries are used up. It ends with Zapier's
  throttled error, and Zapier runs it again later: after the number of
  seconds beliq names in `Retry-After`, at least 10, or after 60 seconds when
  beliq names none in seconds. This covers a 502 or a 503, a 429 other than
  `QUOTA_EXCEEDED` and `DOCUMENT_CEILING_REACHED`, and a connection that
  failed. beliq does not charge a repeat of a charged request within 15
  minutes, up to 10 repeats. Every other failure, a 504 included, still fails
  the step at once, and so does a connection test.

## 1.0.5 - 2026-11-18

- Convert Invoice no longer has the input **Accept Loss of the French Cadre
  de Facturation Code**. beliq converts a CII invoice whose business process
  type (BT-23) holds a French cadre de facturation code into UBL, and into
  XRechnung from a non-XRechnung source, with the code in `cbc:ProfileID`, where
  the converted document passes
  the target's rules. A Factur-X EXTENDED or EXTENDED-CTC-FR source is still
  refused. A converted UBL invoice that does not carry the source's BT-23 is
  refused with `CONVERSION_LOSSY_FAILCLOSED`
  (https://docs.beliq.eu/api-reference/convert/). A Zap still on 1.0.4 keeps
  working: the API accepts the input's option, and it has no effect.
- 1.0.4 said that with the input the code is dropped, and that the result
  therefore fails the French CTC rule BR-FR-08. Neither held: the conversion
  carried the code into `cbc:ProfileID`, where BR-FR-08 tests it, and listed
  it in Lost Elements all the same. A lossy refusal now shows the API's own
  message and code, with no hint about the input.

## 1.0.4 - 2026-11-12

- Convert Invoice has the input **Accept Loss of the French Cadre de
  Facturation Code**, off by default. beliq's conversion from CII to UBL does
  not carry the French cadre de facturation code (BT-23) across, so beliq
  refuses to convert a CII invoice that carries one into UBL or XRechnung UBL.
  With the input set to true, the code is dropped and listed in Lost Elements
  (https://docs.beliq.eu/api-reference/convert/), and the result fails the
  French CTC rule BR-FR-08, which requires the code in a UBL invoice. Before,
  such an invoice could not be converted into those targets from Zapier. The
  input lifts no other refusal. When the API refuses a lossy conversion and the
  input is not set, the error now names the input.
- Convert Invoice returns each `lostElements` entry as the object the API
  sends, with `path`, `value`, `reason`, `severity` and `acceptableLoss`
  (https://docs.beliq.eu/api-reference/convert/#lostelement-schema), which
  Zapier shows as line items. It returned the text `[object Object]` for every
  entry. When the list would pass the API's 6 KB header cap, it holds one entry
  with `truncated` set to true instead, and `lostElementsCount` stays the exact
  count.
- Validate Invoice's Format dropdown offers FatturaPA (Italy), Facturae
  (Spain) and e-SLOG (Slovenia) too, and Poland's KSeF FA(3) format: KSeF
  FA(3) format-ready. `GET /v1/rulesets` states how deep the check of each
  goes. Beliq does not operate KSeF submission: transmission via your chosen
  intermediary.
- Moves to `@beliq/sdk` 0.7.3. Validate Invoice declares the new output field
  **Ruleset Superseded On**, as it lists every key of the SDK's result: the
  date the successor of a ruleset that ran became mandatory, beside a
  `RULESET_SUPERSEDED` warning. Validate Invoice sends no ruleset pin or as-of
  date, so from Zapier it comes only when the outgoing version of a format in
  its notice period ran on the default path.
- No retry starts later than 20 seconds after the first attempt. A retry that
  would start later ends the call with beliq's own error instead, such as
  `DATABASE_UNAVAILABLE`, `RATE_LIMITED` or `ENGINE_UNAVAILABLE`, where the
  answer's `Retry-After` does not fit in what is left. Zapier ends every action
  at 30 seconds, and the SDK's own budget of 15 minutes would always be cut
  there with Zapier's "did not respond in-time". An attempt that is still
  running at 30 seconds meets that cut.

## 1.0.3 - 2026-10-26

- Validate Invoice returns every field of the API's verdict as it came, each
  declared as an output field, plus **Summary** and **Check Depth**. Check Depth
  is the badge label the API sent (`verificationBadgeLabel`), or
  `check depth not stated` when it sent none. Summary gives the verdict with that
  depth and its counts, after the lines of a France CTC block, which the API
  reports apart from `valid`. It had returned the answer with three declared
  fields and a description that named national business rules for every
  format.
- Generate Invoice asks for the API's JSON envelope, the only answer that
  carries the verdict's check depth, and returns the same Summary and Check
  Depth. With Verify off no ruleset runs, Summary says `NOT VALIDATED` and no
  depth is named; Summary says that `verified` is false and that `valid` then
  says nothing about the document. For a PDF, Summary names the XML the verdict
  is about, by the `pdfKind` the API sends: the one embedded in a hybrid PDF,
  or the one a visualization PDF was rendered from, which the step does not
  return. The Output Envelope field is gone: generate never sends it,
  so it was always empty.
- Convert Invoice names the file after the answer's content type. A Factur-X or
  ZUGFeRD target returns CII XML for an XML source, which had been named
  `invoice.pdf`. A PDF answer carries a **PDF Note** that says what the PDF is.
  An answer that is neither PDF nor XML fails the step and passes nothing on.
- Parse Invoice's four mapped invoice fields say in their labels that the API
  leaves a field out when the parser read no value for it.
- The samples Zapier shows before a test run are answers of the live API,
  recorded on 2026-10-25, the Generate XML sample a whole recorded document.
- `@beliq/sdk` 0.5.2, up from 0.4.5, for the verdict and convert wording in
  `@beliq/sdk/helpers`. The build resolves modules as Node 16 does, which reads
  that subpath; the compiled output is otherwise unchanged.
- The README and package description no longer call the documents compliant or
  the rules authority-pinned and drift-checked, and no longer list a badge per
  format: `GET /v1/rulesets` lists each format beliq offers with its badge,
  and a verdict carries its label when the API states one.

## 1.0.2 - 2026-09-26

- Generate Invoice's PDF-only output fields (File, Filename, Size (bytes), PDF
  Kind) carry sample values, so the Zap editor shows them before a test run.

## 1.0.1 - 2026-09-24

- The Output field's help text says NLCIUS always returns XML. Choosing NLCIUS
  sends Peppol BIS with the `netherlands-nlcius` profile as XML, so an Output of
  PDF was dropped without a word; it still is, but the form now says so.
- `@beliq/sdk` 0.4.0, up from 0.3.1.
- `zapier-platform-core` 19.1.0, up from 19.0.0, which clears Zapier's D027
  upgrade warning.

## 1.0.0 - 2026-09-15

First version pushed to Zapier (integration `App246379`, private).

- Generate Invoice (generate_invoice). Build an EN 16931 e-invoice from
  structured JSON as XML or a hybrid PDF/A-3, with a saved PDF template and a
  verify option.
- Validate Invoice (validate_invoice). Check a document against EN 16931 and
  national business rules.
- Parse Invoice (parse_invoice). Extract structured fields from an invoice
  document.
- Convert Invoice (convert_invoice). Convert between EN 16931 formats (CII, UBL,
  XRechnung, ZUGFeRD, Factur-X, Peppol BIS) and report which elements did not
  carry over.
- Powered by the official `@beliq/sdk`, so every action drives the same tested
  transport.
- NLCIUS generate target (Peppol BIS with the `netherlands-nlcius` profile).
- Profile is gated per standard. XRechnung and Peppol BIS pin their own, so a
  Profile chosen for them is dropped rather than sent as a 422; ZUGFeRD does not
  accept the France CTC overlay profile.
- Verify defaults on, so an invalid document fails instead of being returned.
- Output=PDF works on XRechnung and Peppol BIS. Those two have no hybrid PDF and
  the API refuses PDF output for them unless the request asks for a visual to
  render, so the choice used to be a 400 nothing the user could type avoided.
  The returned PDF is a visualization with no XML inside it; for those two
  standards the legal document is still the XML.
- The prefilled invoice's Peppol ids are valid GLNs. Both carried a wrong GS1
  check digit, so a first run on Peppol BIS was four fatal
  `PEPPOL-COMMON-R040`s. XRechnung never showed it: its builder addresses the
  party by email and ignores the Peppol id entirely.
- `@beliq/sdk` 0.3.x, which adds a per-attempt deadline and retries transient
  failures.
