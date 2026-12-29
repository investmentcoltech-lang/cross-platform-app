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
    background: "#f4f2ed",
    foreground: "#1a1917",
    card: "#fbfaf7",
    cardForeground: "#1a1917",
    primary: "#75602c",
    primaryForeground: "#ffffff",
    secondary: "#e8e5dd",
    secondaryForeground: "#26241f",
    muted: "#ebe8e1",
    mutedForeground: "#5a5850",
    destructive: "#a3372e",
    destructiveForeground: "#ffffff",
    border: "#d8d4ca",
    input: "#ebe8e1",
  },
  dark: {
    background: "#0d0d0e",
    foreground: "#eceae5",
    card: "#161617",
    cardForeground: "#eceae5",
    primary: "#cdb686",
    primaryForeground: "#15130d",
    secondary: "#202022",
    secondaryForeground: "#e4e2dc",
    muted: "#1b1b1d",
    mutedForeground: "#a5a29a",
    destructive: "#e58378",
    destructiveForeground: "#210a07",
    border: "#2b2b2e",
    input: "#1c1c1e",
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
