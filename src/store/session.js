const KEY = 'ai_diagnostic_session';

export function loadSession() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSession(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {}
}

export function clearSession() {
  localStorage.removeItem(KEY);
}

export const INITIAL_STATE = {
  phase: 'welcome',
  intake: null,
  research: null,
  round1Questions: [],
  round1Answers: [],
  scores: null,
  chosenFunction: null,
  round2Questions: [],
  round2Answers: [],
  diagnosis: null,
};
