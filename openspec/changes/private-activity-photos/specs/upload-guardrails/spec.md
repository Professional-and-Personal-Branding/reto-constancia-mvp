## MODIFIED Requirements

### Requirement: Upload signatures are bound to challenge, participant and purpose
`POST /api/upload/sign` SHALL accept only `challengeId` (UUID) and `purpose` (`activity` or
`payment-proof`). The folder MUST be derived by the server as
`<base>/<challengeId>/<authenticated user id>/<purpose>` and the signature MUST cover
`allowed_formats`, `folder`, `timestamp` and `type` with the value `authenticated`, so that every
file is stored with authenticated delivery, and the response SHALL include
`type: "authenticated"`. For `activity` the signature MUST also cover `eager` with the platform's
two derived images (a thumbnail and a view-size JPEG), and the response SHALL include that `eager`
value; for `payment-proof` the response SHALL NOT include `eager`. The response SHALL include the
folder, `allowedFormats` and `maxBytes`. A body with any other field, such as `folder`,
`resourceType`, `type` or `eager`, MUST be rejected with 400.

#### Scenario: Activity signature
- **GIVEN** a participant of an `ACTIVE` challenge
- **WHEN** they request a signature with purpose `activity`
- **THEN** the response is 201 with their own folder, `allowedFormats` `heic,jpg,png,webp`, `maxBytes` 10485760, `type` `authenticated` and the `eager` list
- **AND** the signature is the one of `allowed_formats`, `eager`, `folder`, `timestamp` and `type=authenticated`

#### Scenario: Payment proof signature
- **GIVEN** a participant of a challenge that is not `COMPLETED`
- **WHEN** they request a signature with purpose `payment-proof`
- **THEN** `allowedFormats` is `heic,jpg,pdf,png,webp`, the folder ends with `/<their id>/payment-proof`, `type` is `authenticated` and there is no `eager`
- **AND** the signature is the one of `allowed_formats`, `folder`, `timestamp` and `type=authenticated`

#### Scenario: Client-chosen folder
- **WHEN** the request body includes `folder`, `resourceType`, `type` or `eager`
- **THEN** the response is 400

#### Scenario: Invalid purpose or challenge id
- **WHEN** `purpose` is not one of the two values or `challengeId` is not a UUID
- **THEN** the response is 400

### Requirement: Activity evidence must be the participant's own upload
Every photo of a new activity, whatever its type (activity, heart rate or metrics), SHALL be
accepted only if its id starts with the participant's `activity` folder for that challenge and its
URL is exactly the storage URL of that id with an allowed extension. In storage mode that URL MUST
be the authenticated delivery URL of the id (with its delivery signature); a public delivery URL
MUST be rejected. Otherwise the activity MUST NOT be created and the response MUST be 400 "La foto
debe subirse desde la plataforma". The system SHALL store the URL without its delivery signature,
so that no stored value opens the file. Activities created by the admin import are not subject to
this rule.

#### Scenario: External URL
- **WHEN** a participant creates an activity with a photo hosted outside the platform storage
- **THEN** the response is 400 "La foto debe subirse desde la plataforma" and nothing is created

#### Scenario: Another participant's photo
- **WHEN** a participant creates an activity using the id of a photo uploaded by someone else in the same challenge
- **THEN** the response is 400 and nothing is created

#### Scenario: Heart-rate capture from the own folder
- **WHEN** a participant creates an activity with an activity photo and a heart-rate capture, both uploaded to their own `activity` folder with authenticated delivery
- **THEN** the activity is created
- **AND** both stored URLs have no delivery signature

#### Scenario: Public delivery URL
- **GIVEN** storage mode
- **WHEN** a participant creates an activity with a photo of their own folder whose URL uses public delivery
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
"Formato no permitido. Usa JPG, PNG, WEBP o HEIC (PDF solo para comprobantes)"). No saved file
MUST be served by a static `/uploads` route (404): payment proofs SHALL be served only through a
signed simulator link issued by the proof access endpoints, and activity photos only through the
signed photo links of `activity-photo-access`. Those links expire and MUST answer 403 "Enlace
vencido o no válido" when expired or altered. The signing key SHALL be generated when the API
starts and MUST NOT come from configuration. The simulator SHALL stay disabled in production.

#### Scenario: Someone else's folder
- **WHEN** a participant uploads to a folder derived for another user
- **THEN** the response is 403

#### Scenario: Format not allowed
- **WHEN** a participant uploads a `.gif` to their activity folder
- **THEN** the response is 400 with the format message

#### Scenario: No file is served statically
- **GIVEN** a proof and an activity photo saved by the simulator
- **WHEN** anyone requests their `/uploads/...` paths
- **THEN** both responses are 404

#### Scenario: Signed simulator link
- **GIVEN** a link issued by the proof access endpoints less than 5 minutes ago
- **WHEN** it is opened without a session
- **THEN** the file is served inline with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`

### Requirement: The web uploads within the participant's challenge
The web SHALL request signatures with the selected challenge and the purpose, forward
`allowed_formats` exactly as signed, forward `type` and `eager` exactly as signed when the
signature carries them, refuse files larger than `maxBytes` before uploading, offer only the
allowed formats in the file pickers, and show Spanish messages for format and size errors.

#### Scenario: File too large
- **WHEN** a participant picks a file larger than `maxBytes`
- **THEN** the web shows "El archivo supera el tamaño máximo (10 MB)" and does not upload it

#### Scenario: Format rejected
- **WHEN** the storage or the simulator rejects the format
- **THEN** the web shows "Formato no permitido. Usa JPG, PNG, WEBP o HEIC (PDF solo para comprobantes)"

#### Scenario: Files uploaded with their delivery type
- **WHEN** a participant uploads a payment proof and an activity photo
- **THEN** both upload requests carry `type=authenticated` as signed
- **AND** only the activity photo request carries `eager`, as signed

### Requirement: Stored files are deleted with an explicit outcome
Deleting a stored file SHALL report `deleted` when the file existed and was removed, `not_found`
when it did not exist, and SHALL fail for any other outcome. In storage mode the deletion SHALL
target the authenticated delivery type first and, when not found, the public one (`upload`), so
that legacy files are still found; it SHALL also remove the file's derived images. The outcome
SHALL be `not_found` only when no targeted type has the file. In local mode it SHALL remove the
file saved for that id, whatever its extension, and MUST NOT touch anything outside the uploads
directory.

#### Scenario: Existing file
- **WHEN** a stored file is deleted
- **THEN** the outcome is `deleted` and the file no longer exists

#### Scenario: Authenticated photo
- **GIVEN** storage mode and an activity photo stored with authenticated delivery
- **WHEN** it is deleted
- **THEN** the storage is asked to delete it as `authenticated` and the outcome is `deleted`

#### Scenario: Legacy public file
- **GIVEN** storage mode and a proof or photo stored with public delivery
- **WHEN** it is deleted
- **THEN** the `authenticated` attempt reports not found, the public attempt deletes it and the outcome is `deleted`

#### Scenario: Missing file
- **WHEN** a file that does not exist is deleted
- **THEN** the outcome is `not_found` and nothing fails

#### Scenario: Path outside the uploads directory
- **WHEN** a deletion is requested for an id that resolves outside the uploads directory
- **THEN** nothing is deleted
