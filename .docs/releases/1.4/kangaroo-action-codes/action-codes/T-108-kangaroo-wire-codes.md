---
id: T-108
status: planned
repo: both
backlog: []
pr:
---
# T-108: Send the firmware's Kangaroo action codes

## Context

The server sends its own Kangaroo action numbers, which are the firmware's shifted by one, so Start runs as Home, Home as Speed, and so on. The fix in this initiative's README: the server and Vue take the firmware's numbers, a migration rewrites stored Kangaroo events, and protocol § C gets the action table in both repos.

## Contract (pinned — do not change)

## Task

## Acceptance criteria

## Out of scope

## Verification

## Failure-mode inventory

## Implementation checklist
