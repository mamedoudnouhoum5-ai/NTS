'use strict';

const ALLOWED_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['review', 'cancelled']),
  review: Object.freeze(['scheduled', 'cancelled']),
  scheduled: Object.freeze(['in_progress', 'cancelled']),
  in_progress: Object.freeze(['completed']),
  completed: Object.freeze([]),
  cancelled: Object.freeze([])
});

function canTransition(from, to) {
  if (from === to) return true;
  return Array.isArray(ALLOWED_TRANSITIONS[from]) && ALLOWED_TRANSITIONS[from].includes(to);
}

module.exports = { ALLOWED_TRANSITIONS, canTransition };
