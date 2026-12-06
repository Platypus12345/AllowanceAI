// Theme selection, in one place so the pre-paint script in index.html and the React
// toggle cannot disagree about what "dark" means.
//
// Three states, not two. "System" is the default and is a real option, not the absence
// of a choice: a phone that switches to dark at sunset should take the app with it,
// and a user who has explicitly picked light at 11pm should be left alone. Collapsing
// this to a boolean loses the difference between "I want light" and "I have not said".

export const THEME_KEY = 'allowanceai.theme';
export const THEMES = ['system', 'light', 'dark'];

/** The stored preference, or 'system' if there is none or it is unrecognised. */
export function readPreference() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    return THEMES.includes(stored) ? stored : 'system';
  } catch {
    // localStorage throws in private mode in some browsers rather than returning null.
    return 'system';
  }
}

export function systemPrefersDark() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

/** What should actually be painted, resolving 'system'. */
export function resolveTheme(preference) {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  return systemPrefersDark() ? 'dark' : 'light';
}

export function applyTheme(preference) {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);

  // The browser chrome (address bar on Android, status bar on iOS standalone) reads
  // this. Left at the light value, a dark app sits under a cream notch.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#121212' : '#f4f1e8');

  return resolved;
}

export function savePreference(preference) {
  try {
    localStorage.setItem(THEME_KEY, preference);
  } catch {
    // A theme that does not survive a reload is still better than a crash.
  }
  return applyTheme(preference);
}
