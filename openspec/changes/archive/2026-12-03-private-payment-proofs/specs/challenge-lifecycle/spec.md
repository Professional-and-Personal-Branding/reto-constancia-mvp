## MODIFIED Requirements

### Requirement: Challenge reads are projected by role
`GET /challenges/active/list`, `GET /challenges/active` and `GET /challenges/:id` SHALL include
`me`: the caller's own enrolment with exactly `paid`, `paidAt`, `amountPaid`, `hasPaymentProof`,
`paymentProofUploadedAt`, `joinedAt` and the derived `paymentStatus` (`pending`, `in_review`,
`partial` or `paid`, as defined in `challenge-finance`), or `null` when the caller is not enrolled.
`hasPaymentProof` SHALL be true when the enrolment has a stored payment proof. `me` MUST NOT include
`paymentProofUrl` or `paymentProofCloudinaryId`. For a PARTICIPANT the response SHALL NOT include
the `participants` key. For an ADMIN the response SHALL keep the `participants` rows with
`user.email` and payment data, plus `me`; each row SHALL carry `hasPaymentProof` and MUST NOT carry
`paymentProofUrl` or `paymentProofCloudinaryId`. The admin list `GET /challenges/:id/participants`
SHALL use the same row projection. Each element of `active/list` SHALL keep `isParticipant` for
both roles.

#### Scenario: Participant lists the active challenges
- **GIVEN** a participant enrolled in an active challenge
- **WHEN** they call `GET /challenges/active/list`
- **THEN** no element has a `participants` key
- **AND** every element has `isParticipant`
- **AND** `me` of the challenge they are enrolled in has exactly the six own-payment keys plus `paymentStatus`, with their own values

#### Scenario: Own proof is reported without its location
- **GIVEN** a participant who uploaded a payment proof
- **WHEN** they call `GET /challenges/:id`
- **THEN** `me.hasPaymentProof` is `true`
- **AND** `me` has no `paymentProofUrl` and no `paymentProofCloudinaryId`

#### Scenario: Participant not enrolled
- **WHEN** a participant who is not enrolled calls `GET /challenges/:id`
- **THEN** `me` is `null` and there is no `participants` key

#### Scenario: Several active challenges
- **GIVEN** two active challenges and a participant enrolled only in the first
- **WHEN** they call `GET /challenges/active/list`
- **THEN** the first has `isParticipant: true` and `me` with data
- **AND** the second has `isParticipant: false` and `me: null`

#### Scenario: Default active challenge
- **WHEN** a participant calls `GET /challenges/active`
- **THEN** the same challenge as before is chosen and it has `me` and no `participants` key

#### Scenario: Enrolled admin
- **GIVEN** an admin enrolled in an active challenge
- **WHEN** they call `GET /challenges/active/list`
- **THEN** `participants` has the full rows with `user.email` and payment data
- **AND** `me` has the admin's own enrolment with its `paymentStatus` and `isParticipant` is `true`

#### Scenario: Admin rows carry no proof location
- **GIVEN** a challenge where one participant uploaded a payment proof
- **WHEN** an admin calls `GET /challenges/:id` or `GET /challenges/:id/participants`
- **THEN** that participant's row has `hasPaymentProof: true` and the others `false`
- **AND** no row has `paymentProofUrl` or `paymentProofCloudinaryId`
