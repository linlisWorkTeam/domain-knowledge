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

### Requirement: 冻结编译依赖
实验策略 MUST 把可解析的跨模块传递头文件单独保存在 supportHeaderPaths，随项目与模块批次冻结。归属和代码生成写入范围由 sourcePaths 决定。

#### Scenario: 模块依赖其他候选的头文件
- **WHEN** 用户确认图策略候选
- **THEN** 编译可读取固定版本的依赖头文件，发布核对该策略生成的候选清单。
