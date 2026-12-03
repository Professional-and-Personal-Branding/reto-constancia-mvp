## MODIFIED Requirements

### Requirement: Activity detail is visible only to its owner or an admin
`GET /activities/:id` SHALL return the activity only to its owner or an admin, whether its photos
are private or not. Its photos SHALL follow `activity-photo-access`: each one carries `isPrivate`
and `thumbUrl`, and the `url` of a private photo MUST NOT open the file. Any other user SHALL get
403 "No puedes ver esta actividad" and no activity data. An unknown id SHALL return 404 to every
role.

#### Scenario: Someone else's activity
- **WHEN** a participant requests an activity that belongs to another participant, even one whose photos are all public
- **THEN** the response is 403 "No puedes ver esta actividad"

#### Scenario: Own activity
- **WHEN** the owner requests their activity
- **THEN** they receive it, including `heartRateCompliant` and, for each photo, `isPrivate` and `thumbUrl`

#### Scenario: Admin
- **WHEN** an admin requests any activity
- **THEN** they receive it

#### Scenario: Unknown activity
- **WHEN** any user requests an activity id that does not exist
- **THEN** the response is 404
