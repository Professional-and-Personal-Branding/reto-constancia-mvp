## MODIFIED Requirements

### Requirement: Upload signatures are bound to challenge, participant and purpose
`POST /api/upload/sign` SHALL accept only `challengeId` (UUID) and `purpose` (`activity` or
`payment-proof`). The folder MUST be derived by the server as
`<base>/<challengeId>/<authenticated user id>/<purpose>` and the signature MUST cover
`allowed_formats`, `folder` and `timestamp`. For `payment-proof` the signature MUST also cover
`type` with the value `authenticated`, so that proofs are stored with authenticated delivery, and
the response SHALL include `type: "authenticated"`; for `activity` the response SHALL NOT include
`type`. The response SHALL include the folder, `allowedFormats` and `maxBytes`. A body with any
other field, such as `folder`, `resourceType` or `type`, MUST be rejected with 400.

#### Scenario: Activity signature
- **GIVEN** a participant of an `ACTIVE` challenge
- **WHEN** they request a signature with purpose `activity`
- **THEN** the response is 201 with their own folder, `allowedFormats` `heic,jpg,png,webp`, `maxBytes` 10485760 and no `type`

#### Scenario: Payment proof signature
- **GIVEN** a participant of a challenge that is not `COMPLETED`
- **WHEN** they request a signature with purpose `payment-proof`
- **THEN** `allowedFormats` is `heic,jpg,pdf,png,webp`, the folder ends with `/<their id>/payment-proof` and `type` is `authenticated`
- **AND** the signature is the one of `allowed_formats`, `folder`, `timestamp` and `type=authenticated`

#### Scenario: Client-chosen folder
- **WHEN** the request body includes `folder`, `resourceType` or `type`
- **THEN** the response is 400

#### Scenario: Invalid purpose or challenge id
- **WHEN** `purpose` is not one of the two values or `challengeId` is not a UUID
- **THEN** the response is 400

### Requirement: The local upload simulator applies the same rules
In development, `POST /api/upload/local` SHALL accept only a folder derived for the caller (400
"Carpeta de subida no válida" for any other pattern, 403 when the folder belongs to another user),
apply the participation rule of the folder's purpose, and accept only that purpose's formats (400
"Formato no permitido. Usa JPG, PNG, WEBP o HEIC (PDF solo para comprobantes)"). Files of the
`payment-proof` purpose MUST NOT be served by the static `/uploads` route (404); they SHALL be
served only through a signed simulator link issued by the proof access endpoints, which expires
after 5 minutes and MUST answer 403 "Enlace vencido o no válido" when expired or altered. The
signing key SHALL be generated when the API starts and MUST NOT come from configuration. The
simulator and its links SHALL stay disabled in production.

#### Scenario: Someone else's folder
- **WHEN** a participant uploads to a folder derived for another user
- **THEN** the response is 403

#### Scenario: Format not allowed
- **WHEN** a participant uploads a `.gif` to their activity folder
- **THEN** the response is 400 with the format message

#### Scenario: Proofs are not served statically
- **GIVEN** a proof saved by the simulator
- **WHEN** anyone requests its `/uploads/...` path
- **THEN** the response is 404
- **AND** an activity photo saved by the simulator is still served from `/uploads/...`

#### Scenario: Signed simulator link
- **GIVEN** a link issued by the proof access endpoint less than 5 minutes ago
- **WHEN** it is opened without a session
- **THEN** the file is served inline with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`

### Requirement: The web uploads within the participant's challenge
The web SHALL request signatures with the selected challenge and the purpose, forward
`allowed_formats` exactly as signed, forward `type` exactly as signed when the signature carries
it, refuse files larger than `maxBytes` before uploading, offer only the allowed formats in the file
pickers, and show Spanish messages for format and size errors.

#### Scenario: File too large
- **WHEN** a participant picks a file larger than `maxBytes`
- **THEN** the web shows "El archivo supera el tamaño máximo (10 MB)" and does not upload it

#### Scenario: Format rejected
- **WHEN** the storage or the simulator rejects the format
- **THEN** the web shows "Formato no permitido. Usa JPG, PNG, WEBP o HEIC (PDF solo para comprobantes)"

#### Scenario: Proof uploaded with its delivery type
- **WHEN** a participant uploads a payment proof
- **THEN** the upload request carries `type=authenticated` as signed
- **AND** an activity photo upload carries no `type`

### Requirement: Stored files are deleted with an explicit outcome
Deleting a stored file SHALL report `deleted` when the file existed and was removed, `not_found`
when it did not exist, and SHALL fail for any other outcome. In storage mode the deletion SHALL
target the delivery type the file was stored with: a file of a `payment-proof` folder SHALL be
deleted as `authenticated` and, when not found, as public (`upload`), so that legacy proofs are
still found; any other file SHALL be deleted as public. The outcome SHALL be `not_found` only when
no targeted type has the file. In local mode it SHALL remove the file saved for that id, whatever
its extension, and MUST NOT touch anything outside the uploads directory.

#### Scenario: Existing file
- **WHEN** a stored file is deleted
- **THEN** the outcome is `deleted` and the file no longer exists

#### Scenario: Authenticated proof
- **GIVEN** storage mode and a proof stored with authenticated delivery
- **WHEN** it is deleted
- **THEN** the storage is asked to delete it as `authenticated` and the outcome is `deleted`

#### Scenario: Legacy public proof
- **GIVEN** storage mode and a proof stored with public delivery
- **WHEN** it is deleted
- **THEN** the `authenticated` attempt reports not found, the public attempt deletes it and the outcome is `deleted`

#### Scenario: Missing file
- **WHEN** a file that does not exist is deleted
- **THEN** the outcome is `not_found` and nothing fails

#### Scenario: Path outside the uploads directory
- **WHEN** a deletion is requested for an id that resolves outside the uploads directory
- **THEN** nothing is deleted

### Requirement: Orphan files can be reported
`node scripts/cloudinary-orphans.mjs` SHALL list every file under the base folder that no
activity photo or payment proof references, whatever its delivery type (public or authenticated),
with id, delivery type, size, date and category (`activity`, `payment-proof` or `legacy`), and the
total size. It SHALL print the storage usage in Cloudinary mode, SHALL delete nothing and SHALL
exit 0. Without Cloudinary credentials and outside local mode it MUST exit 1 with a clear message.

#### Scenario: Local report
- **GIVEN** local mode with one referenced file and one unreferenced file
- **WHEN** the script runs
- **THEN** it lists only the unreferenced file, with its category, and exits 0 without deleting it

#### Scenario: Both delivery types
- **GIVEN** Cloudinary mode with an unreferenced public activity photo and an unreferenced authenticated proof
- **WHEN** the script runs
- **THEN** both are listed, each with its delivery type and category
