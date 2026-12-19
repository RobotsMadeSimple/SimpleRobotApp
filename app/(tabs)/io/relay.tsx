import { DeviceStatusBar, IORow } from "@/src/components/ui/io/ioShared";
import { useRelayIO } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { Settings2 } from "lucide-react-native";
import { useFocusEffect } from "expo-router";
import { usePushOnce } from "@/src/hooks/usePushOnce";
import { useCallback } from "react";
import React from "react";
import { View } from "react-native";

import {
  Button,
  buttonTextColor,
  Card,
  colors,
  Divider,
  PageHeader,
  Screen,
  SectionHeader,
  StatusPill,
} from "@/src/components/ui/kit";

export default function RelayPage({ embedded }: { embedded?: boolean } = {}) {
  const relay     = useRelayIO();
  const connected = relay?.connected ?? false;
  const relays    = relay?.relays ?? [false, false, false, false];
  const names     = relay?.names  ?? ["Relay 1", "Relay 2", "Relay 3", "Relay 4"];
  const serial    = relay?.serial ?? "";
  const pushOnce  = usePushOnce();

  // Refresh live IO on entry. relayIO is otherwise only updated on connect or
  // after the app's own toggle actions, so a relay changed by a running program
  // (behind the app's back) would show stale/off state until this fetch.
  useFocusEffect(
    useCallback(() => {
      robotClient.getIO().catch(() => {});
    }, [])
  );

  const activeRelays = relays.filter(Boolean).length;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {!embedded && (
        <PageHeader
          title="USB Relay Board"
          subtitle={`DCTTECH 4CH · HID${serial ? ` · ${serial}` : ""}`}
        />
      )}
      <Screen>
        <DeviceStatusBar
          connected={connected}
          actions={
            <Button
              variant="secondary"
              size="sm"
              label="Configure"
              icon={<Settings2 size={15} color={buttonTextColor("secondary")} />}
              onPress={() => pushOnce("/(tabs)/io/configure-relay")}
            />
          }
        />
        <SectionHeader title="Relays" right={<StatusPill label={`${activeRelays}/4 on`} tone="neutral" />} />
        <Card padded={false}>
          {[0, 1, 2, 3].map((i) => (
            <React.Fragment key={i}>
              <IORow
                label={names[i] ?? `Relay ${i + 1}`}
                sublabel={`Channel ${i + 1}`}
                type="Output"
                value={relays[i] ?? false}
                onToggle={() => robotClient.setRelay(i + 1, !(relays[i] ?? false))}
              />
              {i < 3 && <Divider inset />}
            </React.Fragment>
          ))}
        </Card>
      </Screen>
    </View>
  );
}

