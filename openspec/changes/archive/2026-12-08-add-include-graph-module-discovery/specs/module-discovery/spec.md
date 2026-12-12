## ADDED Requirements

### Requirement: Offer optional dependency-based module discovery
The system SHALL retain same-path-stem discovery by default and SHALL offer an explicit C/C++ dependency strategy that groups eligible modules from bounded, versioned include evidence.

#### Scenario: Group eligible files from local includes
- **WHEN** the dependency strategy analyzes a fixed source revision containing resolved local includes
- **THEN** it returns deterministic same-language groups with the same eligible file coverage and reports dependency evidence

#### Scenario: Preserve isolated and unsupported candidates
- **WHEN** a candidate has no eligible inter-module edge or its language is unsupported
- **THEN** it retains its existing file range and eligibility

#### Scenario: Reject analysis that exceeds the graph budget
- **WHEN** the fixed input exceeds a file count, decoded source size, or resolved edge bound
- **THEN** the graph preview fails with a documented diagnostic and the default strategy remains available

### Requirement: Bind dependency preview confirmation to the discovery strategy
The system SHALL bind the selected strategy and proposed file groups to the preview and validate them when creating a project snapshot.

#### Scenario: Confirm a dependency candidate after a worktree edit
- **WHEN** the user saves an eligible dependency candidate using its preview identifier, fixed revision, and strategy
- **THEN** the snapshot contains the reviewed candidate's fixed file range and existing project constraints

#### Scenario: Reject a confirmation with a different strategy
- **WHEN** a confirmation names a different valid strategy from the one recorded in the preview
- **THEN** it returns a conflict and creates no snapshot or knowledge task

#### Scenario: Review graph evidence in the Console
- **WHEN** a user selects the experimental strategy and previews a source directory
- **THEN** the Console shows the candidate counts and dependency observations, including resolved targets in other candidates, and submits the strategy together with the preview when saving
