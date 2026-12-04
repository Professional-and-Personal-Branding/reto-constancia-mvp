# activity-photo-access Specification

## Purpose
Lets participants choose whether each activity photo is private, keeps private photos reachable only through short-lived links for their owner and administrators, and warns that a not private photo has a permanent link.

## Requirements

### Requirement: Participants choose each photo's privacy when uploading it
Each activity photo SHALL be private or not private, as chosen by the participant for that photo
when uploading it, whatever its type (activity, heart rate or metrics). The choice SHALL default
to private. A private photo SHALL be stored with authenticated delivery and opened only through
expiring links; a not private photo SHALL be stored with public delivery, so its storage link
opens without a session and does not expire. Inside the platform both SHALL be visible only to
the photo's owner and the admins. The privacy SHALL be fixed when the file is uploaded: it MUST
NOT change when the photo is kept or re-tagged in a resubmission, and changing it SHALL require
uploading the photo again.

#### Scenario: Default choice
- **WHEN** a participant registers an activity without touching the privacy selectors
- **THEN** every photo is stored as private

#### Scenario: Heart-rate capture marked not private
- **WHEN** a participant marks their heart-rate capture "No privada" and registers the activity
- **THEN** the capture is stored with public delivery and its `isPrivate` is false
- **AND** another participant still cannot see the activity or the capture in the platform

#### Scenario: Kept and re-tagged photo
- **GIVEN** a rejected activity with a private photo stored as type `ACTIVITY`
- **WHEN** the owner resubmits it re-tagged as `HEART_RATE`
- **THEN** the photo is still private

### Requirement: Activity responses carry photo privacy and short-lived links
Every API response that includes an activity's photos SHALL give each photo `isPrivate`, derived
from its stored URL, and a `thumbUrl`. For a private photo `thumbUrl` SHALL be a link to the photo
file route for the `thumb` variant that expires between 10 and 15 minutes after it is issued, its
expiry rounded up to a 5-minute boundary so that repeated reads in the same interval return the
same link. For a not private photo it SHALL be the public thumbnail URL in storage mode, and the
stored URL in local mode; for a photo hosted outside the platform (imports, seed) it SHALL be the
stored URL. Each photo SHALL keep `id`, `url`, `cloudinaryId`, `type` and `uploadedAt`; for a
private photo `url` MUST NOT open the file. No response SHALL contain a storage delivery signature
or a link that does not expire for a private photo.

#### Scenario: Owner reads their activities
- **GIVEN** an activity with a private activity photo and a private heart-rate capture
- **WHEN** the owner requests `GET /activities/me`
- **THEN** each photo has `isPrivate` true and a `thumbUrl` that serves the thumbnail
- **AND** opening its `url` directly does not serve the file

#### Scenario: Same link within the interval
- **WHEN** the admin reads the pending queue twice within the same 5-minute interval
- **THEN** each private photo has the same `thumbUrl` both times

#### Scenario: Imported photo
- **GIVEN** an imported activity whose photo is an external URL
- **WHEN** an admin reads it
- **THEN** its `thumbUrl` is the stored URL

### Requirement: Private photo files are served only through signed links
`GET /api/upload/photo` SHALL serve a private photo only when `id`, `variant` (`thumb` or `view`)
and `exp` carry a valid signature issued by the API and `exp` has not passed; it SHALL NOT require
a session. An expired or altered link, or an id outside the platform folder, MUST answer 403
"Enlace vencido o no válido"; a missing or not private file SHALL answer 404 "Foto no encontrada".
In storage mode it SHALL serve the derived image of the variant, fetched by the server with a
signed delivery URL that MUST NOT reach the client; in local mode it SHALL serve the saved private
file for both variants. The response SHALL be inline with `Cache-Control: private` and a `max-age`
no longer than the time left before `exp`, `X-Content-Type-Options: nosniff` and
`Content-Security-Policy: sandbox`. The route SHALL have its own rate limit, high enough for a full
validation queue.

#### Scenario: Valid thumbnail link
- **GIVEN** a private photo's `thumbUrl` issued less than 10 minutes ago
- **WHEN** it is requested without a session
- **THEN** the image is served with `Cache-Control: private`

#### Scenario: Expired or altered link
- **WHEN** a link is requested after its `exp`, or with `id`, `variant` or `exp` changed
- **THEN** the response is 403 "Enlace vencido o no válido"

#### Scenario: Full queue
- **WHEN** a browser loads 60 thumbnails of the queue within a minute
- **THEN** none is answered with 429

### Requirement: Owners and admins open a photo at view size
`GET /api/activities/:id/photos/:photoId/link` SHALL answer `{ url, expiresAt }` with
`Cache-Control: no-store` to the activity's owner or an admin, in every challenge state. For a
private photo `url` SHALL be a link to the photo file route for the `view` variant that expires 5
minutes after it is issued. For a not private photo or one hosted outside the platform `url` SHALL
be its public view URL or its stored URL, and `expiresAt` null. Any other user MUST get 403 "No
puedes ver esta actividad"; an unknown activity SHALL answer 404 "Actividad no encontrada" and a
photo that does not belong to the activity 404 "Foto no encontrada".

#### Scenario: Admin opens a private heart-rate capture
- **WHEN** an admin requests the link of a pending activity's private heart-rate capture
- **THEN** the response is 200 with a `url` that serves a JPEG of the capture and an `expiresAt` 5 minutes ahead

#### Scenario: Another participant
- **WHEN** a participant requests the link of a photo of someone else's activity
- **THEN** the response is 403 "No puedes ver esta actividad"

#### Scenario: Photo of another activity
- **WHEN** the owner requests a photo id that belongs to a different activity
- **THEN** the response is 404 "Foto no encontrada"

### Requirement: The web lets participants choose privacy and shows photos without permanent links
Each photo field of the upload form SHALL offer a radio group "Privacidad de la foto" with
"Privada (recomendado)" selected by default and "No privada", reset to private for every new
activity. Selecting "No privada" SHALL show, in a status region, "Cualquier persona que tenga el
enlace de esta foto podrá abrirla, sin iniciar sesión y sin vencimiento. En la plataforma solo la
verán tú y los administradores."; on the heart-rate capture field that warning SHALL be preceded by
"Esta captura puede mostrar datos de salud (frecuencia cardíaca, ritmo o ubicación).". The value
selected when the form is submitted SHALL be the one uploaded. In resubmission mode each stored
photo SHALL show its privacy read-only ("Privada" or "No privada") with "Para cambiarla, quítala y
vuelve a subirla.", and new files SHALL get the selector. The validation queue and the
resubmission form SHALL display photos with their `thumbUrl`; in the queue each thumbnail SHALL be
a button "Ver foto" (its accessible name including the photo type) that requests the view link on
click and opens it in a new tab without access to the opener, public photos SHALL carry a "No
privada" badge, and a failure SHALL show "No se pudo abrir la foto. Intenta de nuevo." next to the
photo. The resubmission form SHALL keep sending each kept photo's `url` and `cloudinaryId` as
received.

#### Scenario: Participant marks the capture public
- **WHEN** the participant selects "No privada" on the heart-rate capture field
- **THEN** the health-data warning and the permanent-link warning are shown and announced

#### Scenario: Admin reviews a capture
- **GIVEN** a pending activity with a private activity photo and a not private heart-rate capture
- **WHEN** the admin opens the validation queue and taps "Ver foto" on the capture
- **THEN** both thumbnails are visible, the capture shows "No privada" and a new tab without `opener` shows it

#### Scenario: Resubmission previews
- **WHEN** the owner opens "Corregir y reenviar" for a rejected activity with stored photos
- **THEN** each stored photo is shown with its privacy, which cannot be changed, and is kept on submit unless removed
