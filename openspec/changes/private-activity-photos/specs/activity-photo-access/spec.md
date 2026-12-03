## ADDED Requirements

### Requirement: Activity responses carry short-lived photo links
Every API response that includes an activity's photos SHALL give each photo a `thumbUrl`. For a
photo stored with authenticated delivery, or saved by the local simulator, `thumbUrl` SHALL be a
link to the photo file route for the `thumb` variant that expires between 10 and 15 minutes after
it is issued, its expiry rounded up to a 5-minute boundary so that repeated reads in the same
interval return the same link. For a photo stored with public delivery or hosted outside the
platform (imports, seed), `thumbUrl` SHALL be the stored URL. Each photo SHALL keep `id`, `url`,
`cloudinaryId`, `type` and `uploadedAt`; for an authenticated photo `url` MUST NOT open the file.
No response SHALL contain a storage delivery signature or a link that does not expire for a photo
stored with authenticated delivery.

#### Scenario: Owner reads their activities
- **GIVEN** an activity with an activity photo and a heart-rate capture stored with authenticated delivery
- **WHEN** the owner requests `GET /activities/me`
- **THEN** each photo has a `thumbUrl` that serves the thumbnail
- **AND** opening its `url` directly does not serve the file

#### Scenario: Same link within the interval
- **WHEN** the admin reads the pending queue twice within the same 5-minute interval
- **THEN** each photo has the same `thumbUrl` both times

#### Scenario: Imported photo
- **GIVEN** an imported activity whose photo is an external URL
- **WHEN** an admin reads it
- **THEN** its `thumbUrl` is the stored URL

### Requirement: Photo files are served only through signed links
`GET /api/upload/photo` SHALL serve a photo only when `id`, `variant` (`thumb` or `view`) and `exp`
carry a valid signature issued by the API and `exp` has not passed; it SHALL NOT require a session.
An expired or altered link MUST answer 403 "Enlace vencido o no válido", an id outside the platform
folder MUST answer 403 with the same message, and a missing file SHALL answer 404 "Foto no
encontrada". In storage mode it SHALL serve the derived image of the variant, fetched by the server
with a signed delivery URL that MUST NOT reach the client; in local mode it SHALL serve the saved
file for both variants. The response SHALL be inline with `Cache-Control: private` and a `max-age`
no longer than the time left before `exp`, `X-Content-Type-Options: nosniff` and
`Content-Security-Policy: sandbox`. The route SHALL have its own rate limit, high enough for a full
validation queue.

#### Scenario: Valid thumbnail link
- **GIVEN** a `thumbUrl` issued less than 10 minutes ago
- **WHEN** it is requested without a session
- **THEN** the image is served with `Cache-Control: private`

#### Scenario: Expired or altered link
- **WHEN** a link is requested after its `exp`, or with `id`, `variant` or `exp` changed
- **THEN** the response is 403 "Enlace vencido o no válido"

#### Scenario: Full queue
- **WHEN** a browser loads 60 thumbnails of the queue within a minute
- **THEN** none is answered with 429

### Requirement: Owners and admins open a photo at view size through a temporary link
`GET /api/activities/:id/photos/:photoId/link` SHALL answer `{ url, expiresAt }` with
`Cache-Control: no-store` to the activity's owner or an admin, in every challenge state. For a
photo stored with authenticated delivery or saved by the local simulator, `url` SHALL be a link to
the photo file route for the `view` variant that expires 5 minutes after it is issued; for a photo
stored with public delivery or hosted outside the platform, `url` SHALL be the stored URL and
`expiresAt` null. Any other user MUST get 403 "No puedes ver esta actividad"; an unknown activity
SHALL answer 404 "Actividad no encontrada" and a photo that does not belong to the activity 404
"Foto no encontrada".

#### Scenario: Admin opens a heart-rate capture
- **WHEN** an admin requests the link of a pending activity's heart-rate capture
- **THEN** the response is 200 with a `url` that serves a JPEG of the capture and an `expiresAt` 5 minutes ahead

#### Scenario: Another participant
- **WHEN** a participant requests the link of a photo of someone else's activity
- **THEN** the response is 403 "No puedes ver esta actividad"

#### Scenario: Photo of another activity
- **WHEN** the owner requests a photo id that belongs to a different activity
- **THEN** the response is 404 "Foto no encontrada"

### Requirement: The web shows private photos without permanent links
The validation queue and the resubmission form SHALL display photos with their `thumbUrl`. In the
queue, each thumbnail SHALL be a button "Ver foto" (its accessible name including the photo type)
that requests the view link on click and opens it in a new tab without access to the opener; when
it fails, the queue SHALL show "No se pudo abrir la foto. Intenta de nuevo." next to the photo. The
resubmission form SHALL keep sending each kept photo's `url` and `cloudinaryId` as received.

#### Scenario: Admin reviews a capture
- **GIVEN** a pending activity with an activity photo and a heart-rate capture
- **WHEN** the admin opens the validation queue and taps "Ver foto" on the capture
- **THEN** both thumbnails are visible and a new tab without `opener` shows the capture

#### Scenario: Resubmission previews
- **WHEN** the owner opens "Corregir y reenviar" for a rejected activity with stored photos
- **THEN** the stored photos are shown as previews and are kept on submit unless removed
