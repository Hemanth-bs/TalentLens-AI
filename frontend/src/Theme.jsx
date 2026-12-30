import { createContext, useContext, useEffect, useLayoutEffect, useState } from "react";
import "./TalentNovaDark.css";

const THEME_KEY = "talentnova_theme";
const ThemeContext = createContext(null);
const normalizeTheme = value => value === "dark" ? "dark" : "light";

function getInitialTheme() {
  try {
    return normalizeTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return "light";
  }
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(getInitialTheme);

  // Theme the document, including dialogs mounted directly on document.body.
  // Apply before React paints; authentication and data fetching are untouched.
  useLayoutEffect(() => {
    document.documentElement.dataset.tnTheme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* storage is optional */ }
  }, [theme]);

  useEffect(() => {
    const sync = event => {
      if (event.key === THEME_KEY) setTheme(normalizeTheme(event.newValue));
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTalentNovaTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("TalentNova theme provider is missing");
  return value;
}

function ThemeIcon({ mode }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {mode === "dark"
        ? <path d="M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z" />
        : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93 6.34 6.34m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>}
    </svg>
  );
}

export function ThemeToggle() {
  const { theme, setTheme } = useTalentNovaTheme();
  const target = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" className="tn-theme-toggle" onClick={() => setTheme(target)}
      aria-label={`Switch to ${target} theme`} title={`Switch to ${target} theme`}>
      <ThemeIcon mode={target}/>
      <span>{target === "dark" ? "Dark" : "Light"}</span>
    </button>
  );
}

export function AppearanceSettings() {
  const { theme, setTheme } = useTalentNovaTheme();
  return (
    <div className="tn-appearance">
      <h3>Appearance</h3>
      <p>Choose your preferred theme. TalentNova remembers it on this browser.</p>
      <div className="tn-theme-options" role="group" aria-label="Appearance theme">
        {["light", "dark"].map(mode => (
          <button type="button" className="tn-theme-option" data-preview={mode}
            aria-pressed={theme === mode} key={mode} onClick={() => setTheme(mode)}>
            <span className="tn-theme-preview" aria-hidden="true">
              <span className="tn-theme-preview-sidebar"><i/><i/><i/></span>
              <span className="tn-theme-preview-main"><i/><i/><span><i/><i/></span></span>
            </span>
            <span className="tn-theme-option-label">
              <ThemeIcon mode={mode}/>
              <strong>{mode === "dark" ? "Dark" : "Light"}</strong>
              {theme === mode && <span className="tn-theme-check" aria-hidden="true">✓</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
