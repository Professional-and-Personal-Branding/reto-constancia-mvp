# upload-guardrails Specification

## Purpose
Keeps file uploads tied to a challenge, a participant and a purpose, so that only participants
spend the storage quota, only allowed formats are stored, and evidence always points to the
participant's own uploads.

## Requirements

### Requirement: Upload signatures are bound to challenge, participant and purpose
`POST /api/upload/sign` SHALL accept only `challengeId` (UUID), `purpose` (`activity` or
`payment-proof`) and an optional `visibility` (`private` or `public`, `private` when absent). The
folder MUST be derived by the server as `<base>/<challengeId>/<authenticated user id>/<purpose>`,
whatever the visibility, and the signature MUST cover `allowed_formats`, `folder` and `timestamp`.
For a private file the signature MUST also cover `type` with the value `authenticated`, and the
response SHALL include `type: "authenticated"`; for a private `activity` file it MUST also cover
`eager` with the platform's two derived images (a thumbnail and a view-size JPEG), and the
response SHALL include that `eager` value. For a public `activity` file the response SHALL include
neither `type` nor `eager`. A `payment-proof` with `visibility` `public` MUST be rejected with 400
"Los comprobantes siempre son privados". The response SHALL include the folder, `allowedFormats`
and `maxBytes`. A body with any other field, such as `folder`, `resourceType`, `type` or `eager`,
MUST be rejected with 400.

#### Scenario: Activity signature
- **GIVEN** a participant of an `ACTIVE` challenge
- **WHEN** they request a signature with purpose `activity` and no `visibility`
- **THEN** the response is 201 with their own folder, `allowedFormats` `heic,jpg,png,webp`, `maxBytes` 10485760, `type` `authenticated` and the `eager` list
- **AND** the signature is the one of `allowed_formats`, `eager`, `folder`, `timestamp` and `type=authenticated`

#### Scenario: Public activity signature
- **WHEN** the participant requests a signature with purpose `activity` and `visibility` `public`
- **THEN** the response has the same folder, no `type` and no `eager`
- **AND** the signature is the one of `allowed_formats`, `folder` and `timestamp`

#### Scenario: Payment proof signature
- **GIVEN** a participant of a challenge that is not `COMPLETED`
- **WHEN** they request a signature with purpose `payment-proof`
- **THEN** `allowedFormats` is `heic,jpg,pdf,png,webp`, the folder ends with `/<their id>/payment-proof`, `type` is `authenticated` and there is no `eager`

#### Scenario: Public payment proof
- **WHEN** a participant requests a `payment-proof` signature with `visibility` `public`
- **THEN** the response is 400 "Los comprobantes siempre son privados"

#### Scenario: Client-chosen folder
- **WHEN** the request body includes `folder`, `resourceType`, `type` or `eager`
- **THEN** the response is 400

#### Scenario: Invalid purpose or challenge id
- **WHEN** `purpose` is not one of the two values or `challengeId` is not a UUID
- **THEN** the response is 400

#### Scenario: Invalid visibility
- **WHEN** `visibility` is neither `private` nor `public`
- **THEN** the response is 400

### Requirement: Only participants can obtain a signature
A signature SHALL be issued only to a participant of the challenge. For `activity` the challenge
MUST be `ACTIVE`; for `payment-proof` it MUST NOT be `COMPLETED`. A non-participant, admins
included, MUST receive 403 "No participas en este reto"; an unknown challenge 404.

#### Scenario: Not a participant
- **WHEN** an authenticated user who is not enrolled requests a signature
- **THEN** the response is 403 "No participas en este reto"

#### Scenario: Activity on an inactive challenge
- **WHEN** a participant requests an `activity` signature for a challenge that is not `ACTIVE`
- **THEN** the response is 400 "El reto no está activo"

#### Scenario: Proof on a closed challenge
- **GIVEN** a `COMPLETED` challenge
- **WHEN** a participant requests a `payment-proof` signature
- **THEN** the response is 400 "No se puede modificar un reto cerrado"

### Requirement: Signature requests are rate limited
The signature endpoint SHALL accept at most `UPLOAD_SIGN_LIMIT` requests per minute per client,
30 by default; beyond that it MUST answer 429.

#### Scenario: Burst of signatures
- **GIVEN** the default limit
- **WHEN** a client requests a 31st signature within one minute
- **THEN** the response is 429

### Requirement: Activity evidence must be the participant's own upload
Every photo of a new activity, whatever its type (activity, heart rate or metrics), SHALL be
accepted only if its id starts with the participant's `activity` folder for that challenge and its
URL is exactly one of the two storage URLs of that id with an allowed extension: the public
delivery URL or the authenticated delivery URL (with its delivery signature); in local mode, the
public or the private simulator path. Any other URL, folder or delivery type MUST be rejected: the
activity MUST NOT be created and the response MUST be 400 "La foto debe subirse desde la
plataforma". The system SHALL store a private photo's URL without its delivery signature, so that
no stored value opens it, and SHALL derive each photo's privacy from its stored URL. Activities
created by the admin import are not subject to this rule.

#### Scenario: External URL
- **WHEN** a participant creates an activity with a photo hosted outside the platform storage
- **THEN** the response is 400 "La foto debe subirse desde la plataforma" and nothing is created

#### Scenario: Another participant's photo
- **WHEN** a participant creates an activity using the id of a photo uploaded by someone else in the same challenge
- **THEN** the response is 400 and nothing is created

#### Scenario: Heart-rate capture from the own folder
- **WHEN** a participant creates an activity with a public activity photo and a private heart-rate capture, both uploaded to their own `activity` folder
- **THEN** the activity is created
- **AND** the capture's stored URL has no delivery signature and both photos keep their privacy

#### Scenario: Other delivery type
- **GIVEN** storage mode
- **WHEN** a participant creates an activity with a photo of their own folder whose URL uses a delivery type other than public or authenticated
- **THEN** the response is 400 "La foto debe subirse desde la plataforma" and nothing is created

#### Scenario: Format not allowed for activities
- **WHEN** a photo id points to a `.pdf` in the activity folder
- **THEN** the response is 400

#### Scenario: Imported activities
- **WHEN** the admin imports activities whose photos are external URLs
- **THEN** the import keeps working

### Requirement: The local upload simulator applies the same rules
In development, `POST /api/upload/local` SHALL accept only a folder derived for the caller (400
"Carpeta de subida no válida" for any other pattern, 403 when the folder belongs to another user),
apply the participation rule of the folder's purpose, and accept only that purpose's formats (400
"Formato no permitido. Usa JPG, PNG, WEBP o HEIC (PDF solo para comprobantes)"). A file sent with
`type` `authenticated` SHALL be saved as private and its URL SHALL use the private simulator path.
Payment proofs and private activity photos MUST NOT be served by the static `/uploads` route (404):
proofs SHALL be served only through a signed simulator link issued by the proof access endpoints,
and private photos only through the signed photo links of `activity-photo-access`. Those links
expire and MUST answer 403 "Enlace vencido o no válido" when expired or altered. Public activity
photos SHALL still be served by the static route. The signing key SHALL be generated when the API
starts and MUST NOT come from configuration. The simulator SHALL stay disabled in production.

#### Scenario: Someone else's folder
- **WHEN** a participant uploads to a folder derived for another user
- **THEN** the response is 403

#### Scenario: Format not allowed
- **WHEN** a participant uploads a `.gif` to their activity folder
- **THEN** the response is 400 with the format message

#### Scenario: Private files are not served statically
- **GIVEN** a proof and a private activity photo saved by the simulator
- **WHEN** anyone requests any `/uploads/...` path of them
- **THEN** the response is 404
- **AND** a public activity photo saved by the simulator is still served from `/uploads/...`

#### Scenario: Signed simulator link
- **GIVEN** a link issued by the proof access endpoints less than 5 minutes ago
- **WHEN** it is opened without a session
- **THEN** the file is served inline with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`

### Requirement: The web uploads within the participant's challenge
The web SHALL request signatures with the selected challenge, the purpose and, for activity
photos, the visibility chosen for that photo; forward `allowed_formats` exactly as signed; forward
`type` and `eager` exactly as signed when the signature carries them; refuse files larger than
`maxBytes` before uploading; offer only the allowed formats in the file pickers; and show Spanish
messages for format and size errors.

#### Scenario: File too large
- **WHEN** a participant picks a file larger than `maxBytes`
- **THEN** the web shows "El archivo supera el tamaño máximo (10 MB)" and does not upload it

#### Scenario: Format rejected
- **WHEN** the storage or the simulator rejects the format
- **THEN** the web shows "Formato no permitido. Usa JPG, PNG, WEBP o HEIC (PDF solo para comprobantes)"

#### Scenario: Files uploaded with their delivery type
- **WHEN** a participant uploads a payment proof, a private activity photo and a public one
- **THEN** the proof and the private photo requests carry `type=authenticated` as signed, and only the private photo request carries `eager`
- **AND** the public photo request carries neither

### Requirement: Stored files are deleted with an explicit outcome
Deleting a stored file SHALL report `deleted` when the file existed and was removed, `not_found`
when it did not exist, and SHALL fail for any other outcome. In storage mode the deletion SHALL
target the authenticated delivery type first and, when not found, the public one (`upload`), and
SHALL also remove the file's derived images. The outcome SHALL be `not_found` only when no targeted
type has the file. In local mode it SHALL remove the file saved for that id, private or public,
whatever its extension, and MUST NOT touch anything outside the uploads directory.

#### Scenario: Existing file
- **WHEN** a stored file is deleted
- **THEN** the outcome is `deleted` and the file no longer exists

#### Scenario: Private photo
- **GIVEN** storage mode and a private activity photo
- **WHEN** it is deleted
- **THEN** the storage is asked to delete it as `authenticated` and the outcome is `deleted`

#### Scenario: Public file
- **GIVEN** storage mode and a public activity photo or a legacy public proof
- **WHEN** it is deleted
- **THEN** the `authenticated` attempt reports not found, the public attempt deletes it and the outcome is `deleted`

#### Scenario: Missing file
- **WHEN** a file that does not exist is deleted
- **THEN** the outcome is `not_found` and nothing fails

#### Scenario: Path outside the uploads directory
- **WHEN** a deletion is requested for an id that resolves outside the uploads directory
- **THEN** nothing is deleted

### Requirement: Cleanup never blocks and never deletes a file in use
Releasing files SHALL happen after the database change is committed and SHALL NOT change the
user's response. It SHALL only consider ids under the configured base folder, never imported
ones, and SHALL skip any id still referenced by an activity photo or a payment proof. Storage
failures MUST be logged with the file id and no personal data.

#### Scenario: Storage down
- **GIVEN** storage deletion fails
- **WHEN** a file is released
- **THEN** a warning with the id is logged and the user's request is unaffected

#### Scenario: Shared file
- **GIVEN** the same file id is attached to two activities
- **WHEN** one of them is deleted
- **THEN** the file is kept

#### Scenario: Imported photo
- **WHEN** an activity created by the import (id `import/...`) is deleted
- **THEN** no storage call is made

### Requirement: Orphan files can be reported
`node scripts/cloudinary-orphans.mjs` SHALL list every file under the base folder that no
activity photo or payment proof references, whatever its delivery type (public or authenticated)
and, in local mode, whether it was saved as public or private, with id, delivery type, size, date
and category (`activity`, `payment-proof` or `legacy`), and the total size. It SHALL print the
storage usage in Cloudinary mode, SHALL delete nothing and SHALL exit 0. Without Cloudinary
credentials and outside local mode it MUST exit 1 with a clear message.

#### Scenario: Local report
- **GIVEN** local mode with one referenced file, one unreferenced public file and one unreferenced private file
- **WHEN** the script runs
- **THEN** it lists only the two unreferenced files, with their category and delivery type, and exits 0 without deleting them

#### Scenario: Both delivery types
- **GIVEN** Cloudinary mode with an unreferenced public activity photo and an unreferenced authenticated proof
- **WHEN** the script runs
- **THEN** both are listed, each with its delivery type and category
