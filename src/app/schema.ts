/**
 * M1 SQLite schema migrations (Assignment 006A).
 *
 * Migrations are append-only: a released migration is never edited; a change
 * is a new entry. The database records every applied version in
 * schema_migrations and refuses to open a database newer than this code.
 *
 * Invariants enforced by the database itself (defence in depth for the
 * coordinator's own checks):
 *   - at most one active run (running, paused or stopping) across the app;
 *   - unique human request IDs for runs and messages (duplicate protection);
 *   - a run's identity, question, mode and budget never change after creation;
 *   - the frozen context of a run never changes;
 *   - attempts never exceed the run's budget and Council attempts follow the
 *     fixed speaker order (turn, speaker and role must match the plan);
 *   - an agent message always names the attempt that produced it.
 * No table stores credentials, tokens or provider configuration.
 */

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const COUNCIL_ORDER_CHECK = `
  (NEW.turn = 1 AND NEW.speaker = 'codex'  AND NEW.role = 'independent') OR
  (NEW.turn = 2 AND NEW.speaker = 'claude' AND NEW.role = 'independent') OR
  (NEW.turn = 3 AND NEW.speaker = 'grok'   AND NEW.role = 'independent') OR
  (NEW.turn = 4 AND NEW.speaker = 'grok'   AND NEW.role = 'critique') OR
  (NEW.turn = 5 AND NEW.speaker = 'claude' AND NEW.role = 'rebuttal') OR
  (NEW.turn = 6 AND NEW.speaker = 'codex'  AND NEW.role = 'summary')`;

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'm1-conversation-core',
    sql: `
CREATE TABLE channels (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE runs (
  id                  TEXT PRIMARY KEY,
  request_id          TEXT NOT NULL UNIQUE,
  channel_id          TEXT NOT NULL REFERENCES channels(id),
  mode                TEXT NOT NULL CHECK (mode IN ('ask', 'council')),
  ask_provider        TEXT CHECK (ask_provider IS NULL OR ask_provider IN ('codex', 'claude', 'grok')),
  question_message_id TEXT NOT NULL,
  question            TEXT NOT NULL,
  status              TEXT NOT NULL CHECK (status IN ('running', 'paused', 'stopping', 'completed', 'incomplete', 'cancelled', 'interrupted')),
  status_reason       TEXT,
  pause_requested     INTEGER NOT NULL DEFAULT 0 CHECK (pause_requested IN (0, 1)),
  attempt_limit       INTEGER NOT NULL CHECK (attempt_limit BETWEEN 1 AND 6),
  attempts_used       INTEGER NOT NULL DEFAULT 0,
  next_turn           INTEGER NOT NULL DEFAULT 1,
  turn_deadline_ms    INTEGER NOT NULL CHECK (turn_deadline_ms > 0),
  run_deadline_at     TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  ended_at            TEXT,
  reviewed_at         TEXT,
  CHECK (attempts_used >= 0 AND attempts_used <= attempt_limit),
  CHECK ((mode = 'ask' AND ask_provider IS NOT NULL AND attempt_limit = 1) OR
         (mode = 'council' AND ask_provider IS NULL AND attempt_limit = 6))
);
-- One active discussion run across the whole application.
CREATE UNIQUE INDEX runs_one_active ON runs ((status IN ('running', 'paused', 'stopping')))
  WHERE status IN ('running', 'paused', 'stopping');

CREATE TABLE messages (
  id          TEXT PRIMARY KEY,
  channel_id  TEXT NOT NULL REFERENCES channels(id),
  seq         INTEGER NOT NULL,
  author_kind TEXT NOT NULL CHECK (author_kind IN ('human', 'agent')),
  provider    TEXT CHECK (provider IS NULL OR provider IN ('codex', 'claude', 'grok')),
  text        TEXT NOT NULL,
  request_id  TEXT UNIQUE,
  run_id      TEXT REFERENCES runs(id),
  attempt_id  TEXT UNIQUE,
  simulated   INTEGER NOT NULL DEFAULT 0 CHECK (simulated IN (0, 1)),
  created_at  TEXT NOT NULL,
  UNIQUE (channel_id, seq),
  CHECK ((author_kind = 'human' AND provider IS NULL AND attempt_id IS NULL AND run_id IS NULL AND request_id IS NOT NULL) OR
         (author_kind = 'agent' AND provider IS NOT NULL AND attempt_id IS NOT NULL AND run_id IS NOT NULL AND request_id IS NULL))
);

-- Frozen context: copies of the selected messages, taken when the run starts.
CREATE TABLE run_context (
  run_id      TEXT NOT NULL REFERENCES runs(id),
  position    INTEGER NOT NULL,
  message_id  TEXT NOT NULL REFERENCES messages(id),
  author_kind TEXT NOT NULL,
  provider    TEXT,
  text        TEXT NOT NULL,
  PRIMARY KEY (run_id, position)
);

CREATE TABLE attempts (
  id                TEXT PRIMARY KEY,
  run_id            TEXT NOT NULL REFERENCES runs(id),
  attempt_no        INTEGER NOT NULL CHECK (attempt_no >= 1),
  turn              INTEGER NOT NULL CHECK (turn >= 1),
  speaker           TEXT NOT NULL CHECK (speaker IN ('codex', 'claude', 'grok')),
  role              TEXT NOT NULL CHECK (role IN ('ask', 'independent', 'critique', 'rebuttal', 'summary')),
  status            TEXT NOT NULL CHECK (status IN ('dispatched', 'settled')),
  outcome           TEXT,
  input_sha256      TEXT NOT NULL,
  input_sources     TEXT NOT NULL,
  input_chars       INTEGER NOT NULL,
  reply_text        TEXT,
  reported_model    TEXT,
  eligible          INTEGER NOT NULL DEFAULT 0 CHECK (eligible IN (0, 1)),
  ineligible_reason TEXT,
  integrity_json    TEXT,
  adapter_settled   INTEGER NOT NULL DEFAULT 0 CHECK (adapter_settled IN (0, 1)),
  late_result_at    TEXT,
  dispatched_at     TEXT NOT NULL,
  deadline_at       TEXT NOT NULL,
  settled_at        TEXT,
  UNIQUE (run_id, attempt_no),
  CHECK ((status = 'dispatched' AND outcome IS NULL) OR (status = 'settled' AND outcome IS NOT NULL)),
  CHECK (eligible = 0 OR (outcome = 'success' AND reply_text IS NOT NULL))
);

CREATE TABLE run_events (
  run_id TEXT NOT NULL REFERENCES runs(id),
  seq    INTEGER NOT NULL,
  at     TEXT NOT NULL,
  type   TEXT NOT NULL,
  data   TEXT NOT NULL,
  PRIMARY KEY (run_id, seq)
);

-- Immutability of a run's identity and frozen inputs.
CREATE TRIGGER runs_identity_immutable
BEFORE UPDATE OF id, request_id, channel_id, mode, ask_provider, question_message_id, question, attempt_limit, turn_deadline_ms, run_deadline_at, created_at ON runs
BEGIN SELECT RAISE(ABORT, 'run identity and frozen inputs are immutable'); END;

CREATE TRIGGER run_context_no_update BEFORE UPDATE ON run_context
BEGIN SELECT RAISE(ABORT, 'frozen context is immutable'); END;
CREATE TRIGGER run_context_no_delete BEFORE DELETE ON run_context
BEGIN SELECT RAISE(ABORT, 'frozen context is immutable'); END;
CREATE TRIGGER run_context_only_at_start BEFORE INSERT ON run_context
WHEN (SELECT attempts_used FROM runs WHERE id = NEW.run_id) <> 0
BEGIN SELECT RAISE(ABORT, 'frozen context is fixed before the first attempt'); END;

CREATE TRIGGER messages_text_immutable BEFORE UPDATE ON messages
BEGIN SELECT RAISE(ABORT, 'messages are immutable'); END;

CREATE TRIGGER run_events_append_only_u BEFORE UPDATE ON run_events
BEGIN SELECT RAISE(ABORT, 'run events are append-only'); END;
CREATE TRIGGER run_events_append_only_d BEFORE DELETE ON run_events
BEGIN SELECT RAISE(ABORT, 'run events are append-only'); END;

-- Attempt accounting: committed before dispatch, never beyond the budget.
CREATE TRIGGER attempts_budget BEFORE INSERT ON attempts
WHEN (SELECT COUNT(*) FROM attempts WHERE run_id = NEW.run_id) >= (SELECT attempt_limit FROM runs WHERE id = NEW.run_id)
BEGIN SELECT RAISE(ABORT, 'attempt budget exhausted'); END;

CREATE TRIGGER attempts_active_run BEFORE INSERT ON attempts
WHEN (SELECT status FROM runs WHERE id = NEW.run_id) IS NOT 'running'
BEGIN SELECT RAISE(ABORT, 'attempts are dispatched only for a running run'); END;

CREATE TRIGGER attempts_council_order BEFORE INSERT ON attempts
WHEN (SELECT mode FROM runs WHERE id = NEW.run_id) = 'council' AND NOT (${COUNCIL_ORDER_CHECK})
BEGIN SELECT RAISE(ABORT, 'Council speaker order violated'); END;

CREATE TRIGGER attempts_ask_order BEFORE INSERT ON attempts
WHEN (SELECT mode FROM runs WHERE id = NEW.run_id) = 'ask' AND NOT
  (NEW.turn = 1 AND NEW.role = 'ask' AND NEW.speaker = (SELECT ask_provider FROM runs WHERE id = NEW.run_id))
BEGIN SELECT RAISE(ABORT, 'Ask speaker violated'); END;

CREATE TRIGGER attempts_identity_immutable
BEFORE UPDATE OF id, run_id, attempt_no, turn, speaker, role, input_sha256, input_sources, input_chars, dispatched_at, deadline_at ON attempts
BEGIN SELECT RAISE(ABORT, 'attempt identity is immutable'); END;

-- A settled attempt's outcome is final (late results never overwrite it).
CREATE TRIGGER attempts_outcome_final
BEFORE UPDATE OF status, outcome, reply_text, eligible ON attempts
WHEN OLD.status = 'settled'
BEGIN SELECT RAISE(ABORT, 'a settled attempt is final'); END;

CREATE INDEX messages_channel ON messages (channel_id, seq);
CREATE INDEX attempts_run ON attempts (run_id, attempt_no);
`,
  },
  {
    // Assignment 007A (M3): application instance lease (A-039-02) and local channel deletion.
    version: 2,
    name: 'm3-instance-lease-and-channel-deletion',
    sql: `
-- One row at most: the application instance that owns this database (A-039-02).
-- A live lease (expires_at in the future) held by another instance refuses a
-- second instance BEFORE it runs restart recovery.
CREATE TABLE app_instance (
  slot         INTEGER PRIMARY KEY CHECK (slot = 1),
  holder       TEXT NOT NULL,
  label        TEXT NOT NULL,
  acquired_at  TEXT NOT NULL,
  heartbeat_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL
);

-- Channel deletion marker. A row exists only inside the one transaction that
-- deletes a channel; every delete below is refused without it, so the
-- immutability of runs, frozen context, events and messages still holds for
-- every channel that is not being deleted.
CREATE TABLE channel_deletions (
  channel_id TEXT PRIMARY KEY
);

DROP TRIGGER run_context_no_delete;
CREATE TRIGGER run_context_no_delete BEFORE DELETE ON run_context
WHEN NOT EXISTS (SELECT 1 FROM channel_deletions d JOIN runs r ON r.channel_id = d.channel_id WHERE r.id = OLD.run_id)
BEGIN SELECT RAISE(ABORT, 'frozen context is immutable'); END;

DROP TRIGGER run_events_append_only_d;
CREATE TRIGGER run_events_append_only_d BEFORE DELETE ON run_events
WHEN NOT EXISTS (SELECT 1 FROM channel_deletions d JOIN runs r ON r.channel_id = d.channel_id WHERE r.id = OLD.run_id)
BEGIN SELECT RAISE(ABORT, 'run events are append-only'); END;

CREATE TRIGGER attempts_delete_guard BEFORE DELETE ON attempts
WHEN OLD.status = 'dispatched'
  OR NOT EXISTS (SELECT 1 FROM channel_deletions d JOIN runs r ON r.channel_id = d.channel_id WHERE r.id = OLD.run_id)
BEGIN SELECT RAISE(ABORT, 'attempts are removed only with their channel, never while dispatched'); END;

CREATE TRIGGER runs_delete_guard BEFORE DELETE ON runs
WHEN OLD.status IN ('running', 'paused', 'stopping')
  OR NOT EXISTS (SELECT 1 FROM channel_deletions d WHERE d.channel_id = OLD.channel_id)
BEGIN SELECT RAISE(ABORT, 'runs are removed only with their channel, never while active'); END;

CREATE TRIGGER messages_delete_guard BEFORE DELETE ON messages
WHEN NOT EXISTS (SELECT 1 FROM channel_deletions d WHERE d.channel_id = OLD.channel_id)
BEGIN SELECT RAISE(ABORT, 'messages are removed only with their channel'); END;

CREATE TRIGGER channels_delete_guard BEFORE DELETE ON channels
WHEN NOT EXISTS (SELECT 1 FROM channel_deletions d WHERE d.channel_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'a channel is removed only by the delete-channel command'); END;
`,
  },
  {
    // Assignment 011A: a run is either simulated or live, fixed when it starts.
    version: 3,
    name: 'live-claude-ask',
    sql: `
ALTER TABLE runs ADD COLUMN execution TEXT NOT NULL DEFAULT 'simulated' CHECK (execution IN ('simulated', 'live'));

CREATE TRIGGER runs_execution_immutable BEFORE UPDATE OF execution ON runs
BEGIN SELECT RAISE(ABORT, 'whether a run is live is immutable'); END;

-- The initial live policy: Claude Code only, Ask only, one attempt.
CREATE TRIGGER runs_live_shape BEFORE INSERT ON runs
WHEN NEW.execution = 'live' AND NOT (NEW.mode = 'ask' AND NEW.ask_provider = 'claude' AND NEW.attempt_limit = 1)
BEGIN SELECT RAISE(ABORT, 'a live run is one Claude Ask with one attempt'); END;

-- A simulated reply can never be stored as a real one, nor the reverse.
CREATE TRIGGER messages_match_execution BEFORE INSERT ON messages
WHEN NEW.author_kind = 'agent' AND NEW.simulated <> (SELECT execution = 'simulated' FROM runs WHERE id = NEW.run_id)
BEGIN SELECT RAISE(ABORT, 'the simulated label must match the run'); END;
`,
  },
  {
    // Assignment 012A: Codex may also be asked live. Everything else about a live run stays as it was; no row changes.
    version: 4,
    name: 'live-codex-ask',
    sql: `
DROP TRIGGER runs_live_shape;
CREATE TRIGGER runs_live_shape BEFORE INSERT ON runs
WHEN NEW.execution = 'live' AND NOT (NEW.mode = 'ask' AND NEW.ask_provider IN ('claude', 'codex') AND NEW.attempt_limit = 1)
BEGIN SELECT RAISE(ABORT, 'a live run is one Ask to Claude or Codex with one attempt'); END;
`,
  },
  {
    // Assignment 013A: Grok may also be asked live. Everything else about a live run stays as it was; no row changes.
    version: 5,
    name: 'live-grok-ask',
    sql: `
DROP TRIGGER runs_live_shape;
CREATE TRIGGER runs_live_shape BEFORE INSERT ON runs
WHEN NEW.execution = 'live' AND NOT (NEW.mode = 'ask' AND NEW.ask_provider IN ('claude', 'codex', 'grok') AND NEW.attempt_limit = 1)
BEGIN SELECT RAISE(ABORT, 'a live run is one Ask to Claude, Codex or Grok with one attempt'); END;
`,
  },
  {
    // Assignment 014A: a live run may also be the fixed six-turn Council, and each of its turns needs Eric's own approval.
    // Purely additive: no table is rebuilt and no existing row changes.
    version: 6,
    name: 'live-council',
    sql: `
DROP TRIGGER runs_live_shape;
CREATE TRIGGER runs_live_shape BEFORE INSERT ON runs
WHEN NEW.execution = 'live' AND NOT (
  (NEW.mode = 'ask' AND NEW.ask_provider IN ('claude', 'codex', 'grok') AND NEW.attempt_limit = 1) OR
  (NEW.mode = 'council' AND NEW.ask_provider IS NULL AND NEW.attempt_limit = 6))
BEGIN SELECT RAISE(ABORT, 'a live run is one Ask to Claude, Codex or Grok with one attempt, or one Council with six'); END;

-- One row per exact text shown to Eric for one turn. "used" means Eric approved it and its one attempt was recorded.
CREATE TABLE live_approvals (
  id            TEXT PRIMARY KEY,
  run_id        TEXT NOT NULL REFERENCES runs(id),
  turn          INTEGER NOT NULL,
  speaker       TEXT NOT NULL,
  role          TEXT NOT NULL,
  input_text    TEXT NOT NULL,
  input_sha256  TEXT NOT NULL CHECK (length(input_sha256) = 64),
  state         TEXT NOT NULL CHECK (state IN ('open', 'used', 'void')),
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  decided_at    TEXT,
  void_reason   TEXT,
  attempt_id    TEXT UNIQUE,
  CHECK ((state = 'open' AND decided_at IS NULL AND attempt_id IS NULL AND void_reason IS NULL) OR
         (state = 'used' AND decided_at IS NOT NULL AND attempt_id IS NOT NULL AND void_reason IS NULL) OR
         (state = 'void' AND decided_at IS NOT NULL AND attempt_id IS NULL AND void_reason IS NOT NULL))
);
CREATE UNIQUE INDEX live_approvals_one_open ON live_approvals (run_id) WHERE state = 'open';
CREATE UNIQUE INDEX live_approvals_once_per_turn ON live_approvals (run_id, turn) WHERE state = 'used';

CREATE TRIGGER live_approvals_shape BEFORE INSERT ON live_approvals
WHEN NEW.state <> 'open' OR NOT (${COUNCIL_ORDER_CHECK})
  OR NOT EXISTS (SELECT 1 FROM runs r WHERE r.id = NEW.run_id AND r.execution = 'live' AND r.mode = 'council' AND r.status = 'running' AND r.next_turn = NEW.turn)
BEGIN SELECT RAISE(ABORT, 'an approval is asked only for the next turn of a running live Council'); END;

CREATE TRIGGER live_approvals_immutable
BEFORE UPDATE OF id, run_id, turn, speaker, role, input_text, input_sha256, created_at, expires_at ON live_approvals
BEGIN SELECT RAISE(ABORT, 'what an approval covers is immutable'); END;

CREATE TRIGGER live_approvals_final BEFORE UPDATE ON live_approvals
WHEN OLD.state <> 'open'
BEGIN SELECT RAISE(ABORT, 'a decided approval is final'); END;

CREATE TRIGGER live_approvals_delete_guard BEFORE DELETE ON live_approvals
WHEN NOT EXISTS (SELECT 1 FROM channel_deletions d JOIN runs r ON r.channel_id = d.channel_id WHERE r.id = OLD.run_id)
BEGIN SELECT RAISE(ABORT, 'approvals are removed only with their channel'); END;

-- No turn of a live Council can be recorded, and so none can be sent, without its own approval of exactly this text.
CREATE TRIGGER attempts_live_council_approved BEFORE INSERT ON attempts
WHEN (SELECT execution = 'live' AND mode = 'council' FROM runs WHERE id = NEW.run_id) AND NOT EXISTS (
  SELECT 1 FROM live_approvals a JOIN runs r ON r.id = a.run_id
  WHERE a.attempt_id = NEW.id AND a.state = 'used' AND a.run_id = NEW.run_id AND a.turn = NEW.turn AND r.next_turn = NEW.turn
    AND a.speaker = NEW.speaker AND a.role = NEW.role AND a.input_sha256 = NEW.input_sha256)
BEGIN SELECT RAISE(ABORT, 'a live Council turn needs the approval of its exact text'); END;

CREATE TRIGGER run_context_not_for_live_council BEFORE INSERT ON run_context
WHEN (SELECT execution = 'live' AND mode = 'council' FROM runs WHERE id = NEW.run_id)
BEGIN SELECT RAISE(ABORT, 'a live Council shares no earlier messages'); END;
`,
  },
  {
    version: 7,
    name: 'automatic-live-council',
    sql: `
-- Eric's one approval of a whole live Council (015A). Only an automatic Council has this row; every other one is approved turn by turn.
CREATE TABLE council_approvals (
  run_id        TEXT PRIMARY KEY REFERENCES runs(id),
  scope_text    TEXT NOT NULL,
  scope_sha256  TEXT NOT NULL CHECK (length(scope_sha256) = 64),
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  ended_at      TEXT,
  end_reason    TEXT,
  CHECK ((ended_at IS NULL) = (end_reason IS NULL))
);

-- Given with the start or never: a discussion that began with single approvals can not become automatic.
CREATE TRIGGER council_approvals_shape BEFORE INSERT ON council_approvals
WHEN NEW.ended_at IS NOT NULL OR EXISTS (SELECT 1 FROM run_events e WHERE e.run_id = NEW.run_id)
  OR NOT EXISTS (SELECT 1 FROM runs r WHERE r.id = NEW.run_id AND r.execution = 'live' AND r.mode = 'council' AND r.status = 'running' AND r.next_turn = 1 AND r.attempts_used = 0)
BEGIN SELECT RAISE(ABORT, 'a whole live Council is approved only at its start'); END;

CREATE TRIGGER council_approvals_immutable
BEFORE UPDATE OF run_id, scope_text, scope_sha256, created_at, expires_at ON council_approvals
BEGIN SELECT RAISE(ABORT, 'what an approval covers is immutable'); END;

CREATE TRIGGER council_approvals_final BEFORE UPDATE ON council_approvals
WHEN OLD.ended_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'an ended approval is final'); END;

CREATE TRIGGER council_approvals_delete_guard BEFORE DELETE ON council_approvals
WHEN NOT EXISTS (SELECT 1 FROM channel_deletions d JOIN runs r ON r.channel_id = d.channel_id WHERE r.id = OLD.run_id)
BEGIN SELECT RAISE(ABORT, 'approvals are removed only with their channel'); END;

CREATE TRIGGER council_approvals_end_with_run AFTER UPDATE OF status ON runs
WHEN NEW.status NOT IN ('running', 'paused')
BEGIN UPDATE council_approvals SET ended_at = COALESCE(NEW.ended_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), end_reason = 'the discussion ended' WHERE run_id = NEW.id AND ended_at IS NULL; END;

-- 1: the exact text was released by the approval of the whole Council; Eric did not decide about this text alone.
ALTER TABLE live_approvals ADD COLUMN automatic INTEGER NOT NULL DEFAULT 0 CHECK (automatic IN (0, 1));

CREATE TRIGGER live_approvals_automatic_insert BEFORE INSERT ON live_approvals
WHEN NEW.automatic = 1 AND NOT EXISTS (SELECT 1 FROM council_approvals c WHERE c.run_id = NEW.run_id AND c.ended_at IS NULL AND NEW.created_at < c.expires_at AND NEW.expires_at <= c.expires_at)
BEGIN SELECT RAISE(ABORT, 'no valid approval of the whole Council'); END;

CREATE TRIGGER live_approvals_automatic_use BEFORE UPDATE OF state ON live_approvals
WHEN OLD.automatic = 1 AND NEW.state = 'used' AND NOT EXISTS (SELECT 1 FROM council_approvals c WHERE c.run_id = OLD.run_id AND c.ended_at IS NULL AND NEW.decided_at < c.expires_at)
BEGIN SELECT RAISE(ABORT, 'no valid approval of the whole Council'); END;

CREATE TRIGGER live_approvals_automatic_immutable BEFORE UPDATE OF automatic ON live_approvals
BEGIN SELECT RAISE(ABORT, 'what an approval covers is immutable'); END;
`,
  },
  {
    version: 8,
    name: 'projects',
    sql: `
-- Projects and their folders (016C). Only names, choices and times: text of a project is never stored in this database, but in the project's own private
-- file (src/projects/). A discussion does not use a project yet, and no message or approval refers to one.
CREATE TABLE projects (
  id          TEXT PRIMARY KEY CHECK (id GLOB 'proj_*' AND length(id) = 37),
  name        TEXT NOT NULL,
  state       TEXT NOT NULL CHECK (state IN ('creating', 'active', 'deleting', 'deleted')),
  created_at  TEXT NOT NULL,
  deleted_at  TEXT,
  include     TEXT NOT NULL DEFAULT '[]',
  patterns    TEXT NOT NULL DEFAULT '[]',
  CHECK ((state = 'deleted') = (deleted_at IS NOT NULL)),
  CHECK (state <> 'deleted' OR name = '')
);
CREATE UNIQUE INDEX projects_name ON projects(name COLLATE NOCASE) WHERE state <> 'deleted';

CREATE TRIGGER projects_state BEFORE UPDATE OF state ON projects
WHEN NOT (OLD.state = NEW.state OR (OLD.state = 'creating' AND NEW.state IN ('active', 'deleted')) OR (OLD.state = 'active' AND NEW.state = 'deleting') OR (OLD.state = 'deleting' AND NEW.state = 'deleted'))
BEGIN SELECT RAISE(ABORT, 'not a step of a project'); END;
CREATE TRIGGER projects_kept BEFORE DELETE ON projects
BEGIN SELECT RAISE(ABORT, 'a deleted project keeps its number'); END;

-- One folder for each project in this version. The path stays on this PC; it is removed with the project.
CREATE TABLE project_sources (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id),
  kind            TEXT NOT NULL CHECK (kind = 'folder'),
  name            TEXT NOT NULL,
  path            TEXT NOT NULL,
  volume_serial   TEXT NOT NULL,
  file_id         TEXT NOT NULL,
  creation_time   TEXT NOT NULL,
  connected_at    TEXT NOT NULL,
  disconnected_at TEXT
);
CREATE UNIQUE INDEX project_sources_connected ON project_sources(project_id) WHERE disconnected_at IS NULL;

-- One project for each channel in this version.
CREATE TABLE project_channels (
  channel_id   TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
  project_id   TEXT NOT NULL REFERENCES projects(id),
  connected_at TEXT NOT NULL
);
CREATE INDEX project_channels_project ON project_channels(project_id);

-- Every permission with its time and wording (PRM-1). The wording names neither the project nor its folder, so the history can stay when a project is deleted.
CREATE TABLE project_permissions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  permission  TEXT NOT NULL CHECK (permission IN ('A1', 'A2')),
  action      TEXT NOT NULL CHECK (action IN ('given', 'withdrawn')),
  wording     TEXT NOT NULL,
  covers      TEXT,
  at          TEXT NOT NULL
);
CREATE TRIGGER project_permissions_fixed BEFORE UPDATE ON project_permissions
BEGIN SELECT RAISE(ABORT, 'the history of permissions never changes'); END;
CREATE TRIGGER project_permissions_kept BEFORE DELETE ON project_permissions
BEGIN SELECT RAISE(ABORT, 'the history of permissions is kept'); END;
`,
  },
  {
    version: 9,
    name: 'investigations',
    sql: `
-- A4, "send content of this project to this company" (016D-1; P-1, PRM-1, PRM-2). One row for each step, never changed. The newest row for a project and a
-- company counts. This version of the application has no screen that writes here.
CREATE TABLE project_sending (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  provider    TEXT NOT NULL CHECK (provider IN ('codex', 'claude', 'grok')),
  action      TEXT NOT NULL CHECK (action IN ('given', 'withdrawn')),
  wording     TEXT NOT NULL,
  at          TEXT NOT NULL
);
CREATE INDEX project_sending_newest ON project_sending(project_id, provider, id);
CREATE TRIGGER project_sending_fixed BEFORE UPDATE ON project_sending
BEGIN SELECT RAISE(ABORT, 'the history of permissions never changes'); END;
CREATE TRIGGER project_sending_kept BEFORE DELETE ON project_sending
BEGIN SELECT RAISE(ABORT, 'the history of permissions is kept'); END;

-- One investigation: one provider, one snapshot, one launch. What was approved is frozen in approval_text; the limits beside it are the ones that are enforced.
-- Of the one-attempt ticket only the SHA-256 is kept; it opens nothing.
CREATE TABLE investigations (
  id                TEXT PRIMARY KEY CHECK (id GLOB 'inv_*' AND length(id) = 36),
  project_id        TEXT NOT NULL REFERENCES projects(id),
  snapshot_number   INTEGER NOT NULL CHECK (snapshot_number > 0),
  snapshot_identity TEXT NOT NULL CHECK (length(snapshot_identity) = 64),
  sending_id        INTEGER NOT NULL REFERENCES project_sending(id),
  provider          TEXT NOT NULL CHECK (provider IN ('codex', 'claude', 'grok')),
  model             TEXT NOT NULL,
  question          TEXT NOT NULL CHECK (question <> ''),
  approval_text     TEXT NOT NULL,
  approval_sha256   TEXT NOT NULL CHECK (length(approval_sha256) = 64),
  approved_at       TEXT NOT NULL,
  max_steps         INTEGER NOT NULL CHECK (max_steps BETWEEN 1 AND 40),
  max_text_bytes    INTEGER NOT NULL CHECK (max_text_bytes BETWEEN 1 AND 409600),
  max_result_bytes  INTEGER NOT NULL CHECK (max_result_bytes BETWEEN 1 AND 16384),
  max_seconds       INTEGER NOT NULL CHECK (max_seconds BETWEEN 1 AND 900),
  ticket_sha256     TEXT NOT NULL UNIQUE CHECK (length(ticket_sha256) = 64),
  state             TEXT NOT NULL CHECK (state IN ('running', 'ended')),
  launched_at       TEXT,
  deadline_at       TEXT,
  ended_at          TEXT,
  outcome           TEXT CHECK (outcome IN ('answered', 'refused', 'withheld', 'stopped', 'timed_out', 'failed', 'interrupted')),
  reason            TEXT,
  limit_reached     INTEGER NOT NULL DEFAULT 0 CHECK (limit_reached IN (0, 1)),
  reported_model    TEXT,
  answer            TEXT,
  evidence          TEXT,
  CHECK ((launched_at IS NULL) = (deadline_at IS NULL)),
  CHECK ((state = 'ended') = (ended_at IS NOT NULL)),
  CHECK ((state = 'ended') = (outcome IS NOT NULL)),
  CHECK ((answer IS NOT NULL) = (outcome IS NOT NULL AND outcome = 'answered'))
);
-- One at a time in this version.
CREATE UNIQUE INDEX investigations_running ON investigations(state) WHERE state = 'running';
CREATE INDEX investigations_project ON investigations(project_id);

CREATE TRIGGER investigations_begin BEFORE INSERT ON investigations
WHEN NEW.state <> 'running' OR NEW.launched_at IS NOT NULL
  OR NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = NEW.project_id AND p.state = 'active')
  OR NOT EXISTS (SELECT 1 FROM project_sending s WHERE s.id = NEW.sending_id AND s.project_id = NEW.project_id AND s.provider = NEW.provider AND s.action = 'given'
    AND NOT EXISTS (SELECT 1 FROM project_sending l WHERE l.project_id = s.project_id AND l.provider = s.provider AND l.id > s.id))
BEGIN SELECT RAISE(ABORT, 'an investigation needs an active project and the permission to send to this company'); END;
CREATE TRIGGER investigations_frozen BEFORE UPDATE OF id, project_id, snapshot_number, snapshot_identity, sending_id, provider, model, question, approval_text, approval_sha256, approved_at,
  max_steps, max_text_bytes, max_result_bytes, max_seconds, ticket_sha256 ON investigations
BEGIN SELECT RAISE(ABORT, 'what was approved never changes'); END;
CREATE TRIGGER investigations_launch_once BEFORE UPDATE OF launched_at, deadline_at ON investigations
WHEN OLD.launched_at IS NOT NULL OR OLD.state <> 'running'
BEGIN SELECT RAISE(ABORT, 'an investigation is launched once'); END;
CREATE TRIGGER investigations_final BEFORE UPDATE ON investigations WHEN OLD.state = 'ended'
BEGIN SELECT RAISE(ABORT, 'an ended investigation is final'); END;
CREATE TRIGGER investigations_kept BEFORE DELETE ON investigations
BEGIN SELECT RAISE(ABORT, 'investigations are kept'); END;
CREATE TRIGGER projects_not_while_investigated BEFORE UPDATE OF state ON projects
WHEN NEW.state IN ('deleting', 'deleted') AND EXISTS (SELECT 1 FROM investigations i WHERE i.project_id = NEW.id AND i.state = 'running')
BEGIN SELECT RAISE(ABORT, 'an investigation is using this project'); END;

-- The access ledger. A row is written before a result is released; a row with a refusal released nothing but that fixed sentence. bytes counts the whole result.
-- places lists what was given: [path] for a name alone, [path, first line, last line] for text.
CREATE TABLE investigation_calls (
  investigation_id TEXT NOT NULL REFERENCES investigations(id),
  number           INTEGER NOT NULL,
  at               TEXT NOT NULL,
  tool             TEXT NOT NULL,
  arguments        TEXT NOT NULL CHECK (length(arguments) <= 2000),
  arguments_sha256 TEXT NOT NULL CHECK (length(arguments_sha256) = 64),
  places           TEXT NOT NULL,
  content_sha256   TEXT NOT NULL CHECK (length(content_sha256) = 64),
  bytes            INTEGER NOT NULL CHECK (bytes >= 0),
  refusal          TEXT,
  PRIMARY KEY (investigation_id, number),
  CHECK (json_valid(places)),
  CHECK (refusal IS NULL OR places = '[]')
) WITHOUT ROWID;
CREATE TRIGGER investigation_calls_allowed BEFORE INSERT ON investigation_calls
WHEN NOT EXISTS (
  SELECT 1 FROM investigations i WHERE i.id = NEW.investigation_id AND i.state = 'running' AND i.launched_at IS NOT NULL AND NEW.at < i.deadline_at
    AND NEW.number = 1 + (SELECT COUNT(*) FROM investigation_calls c WHERE c.investigation_id = NEW.investigation_id)
    AND (NEW.refusal IS NOT NULL OR (
      NEW.number <= i.max_steps AND NEW.bytes <= i.max_result_bytes
      AND NEW.bytes + (SELECT COALESCE(SUM(c.bytes), 0) FROM investigation_calls c WHERE c.investigation_id = NEW.investigation_id AND c.refusal IS NULL) <= i.max_text_bytes)))
BEGIN SELECT RAISE(ABORT, 'not allowed by the limits of this investigation'); END;
CREATE TRIGGER investigation_calls_fixed BEFORE UPDATE ON investigation_calls
BEGIN SELECT RAISE(ABORT, 'the ledger never changes'); END;
CREATE TRIGGER investigation_calls_kept BEFORE DELETE ON investigation_calls
BEGIN SELECT RAISE(ABORT, 'the ledger is kept'); END;

-- The result was handed to the operating system completely. A ledger row without this one is "not confirmed".
CREATE TABLE investigation_deliveries (
  investigation_id TEXT NOT NULL,
  number           INTEGER NOT NULL,
  at               TEXT NOT NULL,
  PRIMARY KEY (investigation_id, number),
  FOREIGN KEY (investigation_id, number) REFERENCES investigation_calls(investigation_id, number)
) WITHOUT ROWID;
CREATE TRIGGER investigation_deliveries_fixed BEFORE UPDATE ON investigation_deliveries
BEGIN SELECT RAISE(ABORT, 'the ledger never changes'); END;
CREATE TRIGGER investigation_deliveries_kept BEFORE DELETE ON investigation_deliveries
BEGIN SELECT RAISE(ABORT, 'the ledger is kept'); END;

-- Searches for the test mark in a provider's own folder (G-6). The row is written before the search begins and uses up the permission, whatever happens then.
-- permitted: how many searches Eric's decision allowed over all time. A row without an end is a search that was interrupted.
CREATE TABLE investigation_mark_searches (
  number           INTEGER PRIMARY KEY CHECK (number >= 1),
  investigation_id TEXT NOT NULL REFERENCES investigations(id),
  decided_on       TEXT NOT NULL,
  permitted        INTEGER NOT NULL,
  started_at       TEXT NOT NULL,
  ended_at         TEXT,
  result           TEXT CHECK (result IS NULL OR json_valid(result)),
  CHECK (number <= permitted),
  CHECK ((ended_at IS NULL) = (result IS NULL))
);
CREATE TRIGGER investigation_mark_searches_begin BEFORE INSERT ON investigation_mark_searches
WHEN NEW.ended_at IS NOT NULL OR NEW.number <> 1 + (SELECT COUNT(*) FROM investigation_mark_searches)
  OR NOT EXISTS (SELECT 1 FROM investigations i WHERE i.id = NEW.investigation_id AND i.state = 'ended' AND i.launched_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'a search belongs to an ended investigation and is counted'); END;
CREATE TRIGGER investigation_mark_searches_once BEFORE UPDATE ON investigation_mark_searches
WHEN OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL OR NEW.number <> OLD.number OR NEW.investigation_id <> OLD.investigation_id
  OR NEW.decided_on <> OLD.decided_on OR NEW.permitted <> OLD.permitted OR NEW.started_at <> OLD.started_at
BEGIN SELECT RAISE(ABORT, 'a search ends once and never changes'); END;
CREATE TRIGGER investigation_mark_searches_kept BEFORE DELETE ON investigation_mark_searches
BEGIN SELECT RAISE(ABORT, 'searches are kept'); END;
`,
  },
];
