## MODIFIED Requirements

### Requirement: Payment state is visible only to its owner and the admin
No API response to a PARTICIPANT SHALL contain a field that identifies another participant's
payment state, amount paid or payment proof (`paid`, `paidAt`, `amountPaid`, `hasPaymentProof`,
`paymentProofUrl`, `paymentProofCloudinaryId`, `paymentProofUploadedAt`). A participant SHALL see
their own payment state through `me`. The `payout` of the results SHALL stay public.

#### Scenario: No field identifies someone else's payment
- **GIVEN** participant A has not paid
- **WHEN** participant B reads the ranking, a challenge detail or the active list
- **THEN** no object about A carries any payment field

#### Scenario: Each participant sees their own state
- **GIVEN** participant A has not paid
- **WHEN** A reads the active list
- **THEN** A's `me.paid` is `false` and `me.hasPaymentProof` tells whether A uploaded a proof

#### Scenario: The pot stays public
- **WHEN** any role reads the results
- **THEN** `payout` is complete

#### Scenario: A winner who did not pay
- **GIVEN** a winner who did not pay
- **WHEN** a participant reads the results
- **THEN** the winner appears in `winners` with their name and no indication of payment

### Requirement: Payment proofs must be the participant's own upload
A participant SHALL be able to attach a payment proof only to a challenge they are enrolled in, and
only with an asset uploaded to their own `payment-proof` folder for that challenge. In storage mode
the URL MUST be exactly the authenticated delivery URL of that id
(`https://res.cloudinary.com/<cloud>/image/authenticated/s--<signature>--/[v<n>/]<id>.<ext>` with
an allowed extension); a public delivery URL (`/image/upload/`) MUST be rejected. In local mode the
URL MUST be exactly the simulator URL of that id. The system SHALL store the URL without its
delivery signature, so that no stored value opens the file. A non-participant MUST receive 403 "No
participas en este reto"; any other proof MUST be rejected with 400 "El comprobante debe subirse
desde la plataforma" and nothing is stored. The closed-challenge rule of "Payments close with the
challenge" still applies first. Admins SHALL NOT attach proofs: the admin payment endpoint MUST
reject proof fields with 400, and marking or unmarking a payment MUST leave the stored proof
unchanged.

#### Scenario: Own proof
- **GIVEN** a participant enrolled in an active challenge
- **WHEN** they attach a proof uploaded to their own `payment-proof` folder
- **THEN** the proof is stored

#### Scenario: Stored without its delivery signature
- **GIVEN** storage mode
- **WHEN** a participant attaches `https://res.cloudinary.com/<cloud>/image/authenticated/s--AbCd1234--/v1/<own folder>/p.pdf`
- **THEN** the stored URL is `https://res.cloudinary.com/<cloud>/image/authenticated/v1/<own folder>/p.pdf`

#### Scenario: Public delivery URL
- **GIVEN** storage mode
- **WHEN** a participant attaches a proof of their own folder with a `/image/upload/` URL
- **THEN** the response is 400 "El comprobante debe subirse desde la plataforma" and nothing is stored

#### Scenario: Someone else's proof
- **WHEN** a participant submits the proof id of another participant
- **THEN** the response is 400 and their record is unchanged

#### Scenario: Not enrolled
- **WHEN** a user who is not enrolled uploads a proof for the challenge
- **THEN** the response is 403 "No participas en este reto"

#### Scenario: Admin sends proof fields
- **WHEN** an admin marks a payment sending `paymentProofUrl` or `paymentProofCloudinaryId`
- **THEN** the response is 400 and the participant record is unchanged

#### Scenario: Unmarking keeps the proof
- **GIVEN** a participant with a stored proof
- **WHEN** the admin marks the payment as unpaid
- **THEN** the stored proof is unchanged

## ADDED Requirements

### Requirement: Payment proofs are opened through a short-lived authorized link
The system SHALL give access to a stored payment proof only through
`GET /challenges/:id/participants/me/payment-proof`, for the caller's own enrolment, and
`GET /challenges/:id/participants/:userId/payment-proof`, for ADMIN only. Both SHALL answer 200
`{ url, expiresAt }` with `Cache-Control: no-store`, in every challenge state. For a proof stored
with authenticated delivery the `url` SHALL be a signed link that expires 5 minutes after it is
issued, and `expiresAt` SHALL be that instant; in local mode the `url` SHALL be a signed simulator
link with the same lifetime. A proof stored with public delivery or an external URL SHALL be
returned as stored, with `expiresAt: null`. An unknown challenge MUST answer 404 "Reto no
encontrado"; a caller who is not enrolled MUST receive 403 "No participas en este reto" on the own
route; a PARTICIPANT MUST receive 403 on the admin route; an enrolment without a proof, or a user
who is not enrolled on the admin route, MUST answer 404 "No hay comprobante cargado". No other
endpoint SHALL return the location of a proof.

#### Scenario: Owner opens their proof
- **GIVEN** a participant with a proof stored with authenticated delivery
- **WHEN** they call `GET /challenges/:id/participants/me/payment-proof`
- **THEN** the response is 200 with a `url` and an `expiresAt` 5 minutes ahead, and `Cache-Control: no-store`

#### Scenario: Admin opens a participant's proof
- **GIVEN** a participant with a stored proof in a `COMPLETED` challenge
- **WHEN** an admin calls `GET /challenges/:id/participants/<that user>/payment-proof`
- **THEN** the response is 200 with a link to that proof

#### Scenario: Another participant asks
- **WHEN** a participant calls the admin route for another participant
- **THEN** the response is 403 and reveals nothing about that participant's proof

#### Scenario: No proof
- **GIVEN** an enrolled participant without a proof
- **WHEN** they call the own route
- **THEN** the response is 404 "No hay comprobante cargado"

#### Scenario: Not enrolled
- **WHEN** a user who is not enrolled calls the own route
- **THEN** the response is 403 "No participas en este reto"

#### Scenario: Legacy and external proofs
- **GIVEN** a proof stored with a public delivery URL or an external seed URL
- **WHEN** its owner or an admin asks for it
- **THEN** the `url` is the stored URL and `expiresAt` is `null`

#### Scenario: Local link expires
- **GIVEN** local mode and a link issued more than 5 minutes ago, or one whose signature was altered
- **WHEN** it is opened
- **THEN** the response is 403 "Enlace vencido o no válido"

### Requirement: The web opens payment proofs through the authorized link
The participant dashboard ("Ver comprobante cargado") and the admin participants page ("Ver
comprobante de pago") SHALL show their control when `hasPaymentProof` is true and, on activation,
SHALL request the link from the corresponding endpoint and open it in a new tab that has no access
to the opener window. If the request fails, the web SHALL close the new tab and show "No se pudo
abrir el comprobante. Intenta de nuevo."; if the browser blocks the new tab, it SHALL show an
"Abrir comprobante" link to the issued URL that opens in a new tab without opener or referrer. The
upload button SHALL read "Reemplazar comprobante" when `hasPaymentProof` is true and "Subir
comprobante" otherwise.

#### Scenario: Participant views their proof
- **GIVEN** a participant who uploaded a proof
- **WHEN** they click "Ver comprobante cargado"
- **THEN** a new tab opens the proof and its `window.opener` is `null`

#### Scenario: Admin views a proof from the queue
- **GIVEN** the "Por revisar" filter with one participant listed
- **WHEN** the admin clicks "Ver comprobante de pago"
- **THEN** a new tab opens that participant's proof

#### Scenario: The link cannot be issued
- **WHEN** the endpoint answers with an error
- **THEN** the new tab is closed and the page shows "No se pudo abrir el comprobante. Intenta de nuevo."
