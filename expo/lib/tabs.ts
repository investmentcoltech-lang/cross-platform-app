import { palette } from "./theme";

export const tabs = [
  {
    name: "index",
    title: "Analysis",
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
    name: "trade",
    title: "Trade",
    sf: "arrow.left.arrow.right",
    selectedSf: "arrow.left.arrow.right",
    md: "swap_horiz",
    selectedMd: "swap_horiz",
    web: "swap_horiz",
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
  light: "#e9e1cb",
  dark: "#2a2518",
} as const;