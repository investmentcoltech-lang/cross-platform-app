import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { colorScheme, useColorScheme } from "nativewind";
import { type ColorValue, DynamicColorIOS, Platform, StyleSheet } from "react-native";

export { innerRadius, radius } from "./radius";

// Spacing steps in pt; the same names as the Tailwind spacing tokens.
export const space = { inline: 4, stack: 8, item: 12, inset: 16, margin: 20, group: 32, pause: 48, hero: 96 } as const;

// One device pixel: the width of every separator line (`border-hairline`, `h-hairline` in classes).
export const hairline = StyleSheet.hairlineWidth;

// Hex mirror of the RGB channels in global.css — change a token in both places.
export const palette = {
  light: {
    background: "#f1f7f8",
    foreground: "#10242b",
    card: "#fbfeff",
    cardForeground: "#10242b",
    primary: "#087b8c",
    primaryForeground: "#ffffff",
    secondary: "#e3eef0",
    secondaryForeground: "#17343c",
    muted: "#e6f0f2",
    mutedForeground: "#48636c",
    destructive: "#b93849",
    destructiveForeground: "#ffffff",
    border: "#d4e1e4",
    input: "#e5eff1",
  },
  dark: {
    background: "#07151e",
    foreground: "#e9f4f7",
    card: "#10232e",
    cardForeground: "#e9f4f7",
    primary: "#42d3e8",
    primaryForeground: "#07151e",
    secondary: "#17303c",
    secondaryForeground: "#e0edf1",
    muted: "#142a35",
    mutedForeground: "#a7bec7",
    destructive: "#ff7185",
    destructiveForeground: "#26080d",
    border: "#29424f",
    input: "#142a35",
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = (typeof palette)[ColorScheme];

// NativeWind's store is what `dark:` utilities read, so hook colors and utilities cannot disagree.
export function useAppColorScheme(): ColorScheme {
  return useColorScheme().colorScheme === "dark" ? "dark" : "light";
}

export function useThemeColors(): ThemeColors {
  return palette[useAppColorScheme()];
}

/**
 * A color with a light and a dark value, for style props on every platform (`DynamicColorIOS` throws on Android).
 *
 * iOS swaps it natively when the appearance changes. Android and web return the value for the scheme at the time
 * of the call, so call it while rendering a component that re-renders on a scheme change (one using `useThemeColors`).
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  if (Platform.OS === "ios") return DynamicColorIOS({ light, dark });
  return colorScheme.get() === "dark" ? dark : light;
}

function navigationTheme(scheme: ColorScheme, base: Theme): Theme {
  const colors = palette[scheme];
  return {
    ...base,
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
}

export const navigationThemes: Record<ColorScheme, Theme> = {
  light: navigationTheme("light", DefaultTheme),
  dark: navigationTheme("dark", DarkTheme),
};
