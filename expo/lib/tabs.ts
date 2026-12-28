import { palette } from "./theme";

export const tabs = [
  {
    name: "index",
    title: "Matches",
    sf: "chart.bar",
    selectedSf: "chart.bar.fill",
    md: "bar_chart",
    selectedMd: "bar_chart",
    web: "bar_chart",
  },
  {
    name: "markets",
    title: "Markets",
    sf: "waveform.path.ecg",
    selectedSf: "waveform.path.ecg",
    md: "monitoring",
    selectedMd: "monitoring",
    web: "monitoring",
  },
  {
    name: "account",
    title: "Account",
    sf: "person.crop.circle",
    selectedSf: "person.crop.circle.fill",
    md: "account_circle",
    selectedMd: "account_circle",
    web: "account_circle",
  },
] as const;

export const accent = {
  light: palette.light.primary,
  dark: palette.dark.primary,
} as const;

export const accentTint = {
  light: "#d8eef0",
  dark: "#183a45",
} as const;