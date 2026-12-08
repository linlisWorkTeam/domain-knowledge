# Module Discovery Specification

## Purpose

Preview module candidates for a frozen source revision and bind the user's selection to the project snapshot that the Knowledge Flywheel will use.

## Requirements

### Requirement: Preview candidates for a fixed source version
The system SHALL return the existing module candidates, the resolved source revision, the grouping strategy, and a content-addressed reference that binds the strategy to the source manifest.

#### Scenario: Repeat the same preview
- **WHEN** the same fixed source manifest is previewed with the same grouping strategy version
- **THEN** both previews return the same reference and module candidates

### Requirement: Bind project confirmation to a preview
When a project creation request includes a preview identifier, the system SHALL require the fixed revision and an explicit module selection or folder definitions. It SHALL validate the preview against that revision and source manifest before saving the project snapshot.

#### Scenario: Confirm a preview after the working directory changes
- **WHEN** the user selects modules from a frozen directory version and the live directory changes before confirmation
- **THEN** the saved snapshot uses the reviewed frozen version and selected source scope

#### Scenario: Reject a preview from a different revision
- **WHEN** the supplied preview identifier belongs to a different fixed source manifest
- **THEN** the request returns a conflict and creates no project snapshot or knowledge task

#### Scenario: Require explicit confirmation inputs
- **WHEN** a request supplies a preview identifier and omits the fixed revision or explicit module scope
- **THEN** the request is rejected as invalid

#### Scenario: Preserve project identity for existing clients
- **WHEN** two valid requests select identical modules, source, and build configuration and only one request includes a valid preview identifier
- **THEN** both return the same project snapshot identity

### Requirement: Show the preview and its confirmation in the Console
The Console SHALL display the resolved revision and the default grouping basis, submit the preview identifier with the selected scope, and show a recovery message if the server returns a preview conflict.

#### Scenario: Save a reviewed module selection
- **WHEN** a user previews a directory and saves a selected default or custom module
- **THEN** the Console submits the preview identifier and the resolved version with the selection and displays the saved project snapshot
