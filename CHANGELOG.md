# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2025-01-XX

### Added

#### Reminder Integration
- **Full Reminder Support**: Complete integration with Todoist Sync API for reminder management
- **Three Reminder Types**:
  - **Relative Reminders**: Set reminders X minutes before task due time
  - **Absolute Reminders**: Set reminders at specific date/time
  - **Location Reminders**: Set reminders based on geographic location (on_enter/on_leave)

#### Task Tools Enhancement
- **create_tasks**: Added optional reminder parameters to create tasks with reminders in one operation
- **get_tasks_list**: Now includes reminder information for each task
- **get_tasks**: Retrieves tasks with their associated reminders
- **update_tasks**: Support for reminder management (add/update/delete/keep)

#### New Reminder Tools
- **get_reminders_list**: Fetch all reminders with optional filtering
- **create_reminders**: Batch create reminders for existing tasks
- **update_reminders**: Batch update existing reminders
- **delete_reminders**: Batch delete reminders by IDs

#### Documentation
- Added comprehensive `REMINDER_INTEGRATION.md` with:
  - Detailed API documentation
  - Usage examples for all reminder types
  - Integration patterns
  - Best practices

### Changed
- Package name: `todoist-mcp` → `todoist-mcp-with-reminder`
- Version reset to 1.0.0 for new package
- Updated README with Reminder feature highlights
- Enhanced LICENSE with dual copyright (original author + enhancement author)

### Technical Details
- Implemented `createSyncApiHandler` for Sync API operations
- Added Zod schemas for reminder validation
- Maintained backward compatibility with all existing features
- No breaking changes to existing API

### Based On
- Original project: [todoist-mcp-server](https://github.com/stanislavlysenko0912/todoist-mcp-server) v1.2.4
- Original author: Stanislav Lysenko
- Enhancement author: Sarozs2863

---

## Previous Versions

For changelog of the original project, see [stanislavlysenko0912/todoist-mcp-server](https://github.com/stanislavlysenko0912/todoist-mcp-server).

