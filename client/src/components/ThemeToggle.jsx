// Light / dark / system.
//
// Three options rather than a switch, because "system" is a real choice and not the
// absence of one — a phone that goes dark at sunset should take the app with it, and
// someone who explicitly picked light at 11pm should be left alone. A boolean toggle
// cannot represent the difference, and silently turns "I have not said" into "I want
// light" the first time it is touched.

import { useCallback, useEffect, useState } from 'react';
import { applyTheme, readPreference, savePreference } from '../utils/theme';

const OPTIONS = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Auto' },
];

export default function ThemeToggle() {
  const [preference, setPreference] = useState(readPreference);

  // The theme is already applied by the inline script in index.html before first
  // paint; this re-applies it so a preference changed in another tab lands here too.
  useEffect(() => {
    applyTheme(preference);
  }, [preference]);

  // While on "system", the OS switching at sunset has to actually switch the app.
  // Without this listener the theme only follows the system on a reload.
  useEffect(() => {
    if (preference !== 'system') return undefined;
    if (typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [preference]);

  const choose = useCallback((value) => {
    setPreference(value);
    savePreference(value);
  }, []);

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className="nb-no-print inline-flex items-center gap-1"
    >
      {OPTIONS.map((o) => {
        const active = preference === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => choose(o.value)}
            className={`nb-btn px-2 py-1 text-xs ${active ? 'nb-btn-pressed' : ''}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
