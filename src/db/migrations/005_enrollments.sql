-- Participants and enrollments (SPEC-enrollments). A seat is taken by any enrollment
-- whose status is not 'cancelled'.
CREATE TABLE participants (
  id             INTEGER PRIMARY KEY,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL,
  email          TEXT,
  birth_date     TEXT NOT NULL,
  guardian_name  TEXT,
  guardian_phone TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_participants_phone ON participants(phone);

CREATE TABLE enrollments (
  id             INTEGER PRIMARY KEY,
  activity_id    INTEGER NOT NULL REFERENCES activities(id),
  participant_id INTEGER NOT NULL REFERENCES participants(id),
  protocol       TEXT NOT NULL UNIQUE,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled')),
  consent_at     TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- One active enrollment per person and activity; also serves the seat count.
CREATE UNIQUE INDEX uq_active_enrollment
  ON enrollments(activity_id, participant_id) WHERE status <> 'cancelled';
-- Participant history and the admin filters (which include cancelled enrollments).
CREATE INDEX enrollments_participant ON enrollments(participant_id);
CREATE INDEX enrollments_activity_status ON enrollments(activity_id, status);
