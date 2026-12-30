// A manual's contents: search and chapters, plus the instruction reference for the programming manual.
// ?manual=gcode opens the G-code one.

import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { ManualContentsView } from "@/src/components/docs/ManualContentsView";
import { PageHeader, Screen, colors } from "@/src/components/ui/kit";
import { usePaneLayout } from "@/src/components/ui/responsive";
import { MANUALS } from "@/src/docs/manual";
import { manualBack, openManual } from "@/src/docs/navigation";

export default function ManualScreen() {
  const which = useLocalSearchParams<{ manual?: string }>().manual === "gcode" ? "gcode" : "program";
  const desktop = usePaneLayout() === "desktop";
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <PageHeader
        title={MANUALS[which].title}
        subtitle={MANUALS[which].subtitle}
        crumbs={[{ label: "Program", href: "/program" }, { label: MANUALS[which].title }]}
        onBack={() => manualBack("/program")}
        connection={false}
      />
      <Screen>
        <ManualContentsView key={which} manual={which} onNavigate={openManual} twoColumn={desktop} />
      </Screen>
    </View>
  );
}

