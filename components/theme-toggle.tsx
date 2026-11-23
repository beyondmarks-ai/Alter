"use client";

import { useEffect, useState } from "react";
import Icon from "./icon";

export default function ThemeToggle() {
  const [theme, setTheme] = useState("dark");
  useEffect(() => { setTheme(document.documentElement.dataset.theme || "dark"); }, []);
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return <button type="button" className="rail-button theme-toggle" aria-label={label} title={label} onClick={() => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try { localStorage.setItem("alter-theme", next); } catch {}
  }}><span className="theme-sun"><Icon name="sun" /></span><span className="theme-moon"><Icon name="moon" /></span></button>;
}
