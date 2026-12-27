import { NativeTabs } from "expo-router/native-tabs";

import { usePlatformTabsOptions } from "@/components/native";
import { useAppColorScheme } from "@/lib/theme";
import { accent, accentTint, tabs } from "@/lib/tabs";

export default function AppTabs() {
  const options = usePlatformTabsOptions();
  const scheme = useAppColorScheme();

  return (
    <NativeTabs
      {...options}
      tintColor={accent[scheme]}
      indicatorColor={accentTint[scheme]}
      labelVisibilityMode="labeled"
    >
      {tabs.map((tab) => (
        <NativeTabs.Trigger key={tab.name} name={tab.name}>
          <NativeTabs.Trigger.Icon
            sf={{ default: tab.sf, selected: tab.selectedSf }}
            md={{ default: tab.md, selected: tab.selectedMd }}
          />
          <NativeTabs.Trigger.Label>{tab.title}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}