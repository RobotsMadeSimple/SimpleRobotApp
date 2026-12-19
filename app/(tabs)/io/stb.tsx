import { DeviceStatusBar, IORow } from "@/src/components/ui/io/ioShared";
import { motionBoardInfo } from "@/src/models/motionBoards";
import { useRobotStatus } from "@/src/providers/RobotProvider";
import { robotClient } from "@/src/services/RobotConnectService";
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react-native";
import React from "react";
import { StyleSheet, View } from "react-native";

import {
  Card,
  colors,
  Divider,
  PageHeader,
  Screen,
  SectionHeader,
  spacing,
  StatTile,
} from "@/src/components/ui/kit";

export default function StbPage({ embedded }: { embedded?: boolean } = {}) {
  const status = useRobotStatus();

  // Only the channels this board really has, named as on its silkscreen.
  const board = motionBoardInfo(status.motionDriver, status.motionBoard);
  const inputValues  = [status.input1,  status.input2,  status.input3,  status.input4];
  const outputValues = [status.output1, status.output2, status.output3, status.output4];
  const inputs  = board.inputs.map(p  => ({ ...p, value: inputValues[p.n - 1] }));
  const outputs = board.outputs.map(p => ({ ...p, value: outputValues[p.n - 1], idx: p.n }));

  const activeInputs  = inputs.filter(i => i.value).length;
  const activeOutputs = outputs.filter(o => o.value).length;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {!embedded && (
        <PageHeader
          title={board.name}
          subtitle={board.about}
        />
      )}
      <Screen>
        <DeviceStatusBar connected={status.driverConnected} />
        <View style={styles.statRow}>
          <StatTile label="Inputs Active" value={`${activeInputs}/${inputs.length}`} icon={ArrowDownToLine} style={styles.statTile} />
          <StatTile label="Outputs On" value={`${activeOutputs}/${outputs.length}`} icon={ArrowUpFromLine}
                    tint={[colors.accent, colors.accentSoft]} style={styles.statTile} />
        </View>

        <SectionHeader title="Inputs" icon={ArrowDownToLine} />
        <Card padded={false}>
          {inputs.map((inp, i) => (
            <React.Fragment key={inp.n}>
              <IORow
                label={inp.label}
                sublabel={`Input ${inp.n} · ${inp.pin}`}
                type="Input"
                value={inp.value}
              />
              {i < inputs.length - 1 && <Divider inset />}
            </React.Fragment>
          ))}
        </Card>

        <SectionHeader title="Outputs" icon={ArrowUpFromLine} />
        <Card padded={false}>
          {outputs.map((out, i) => (
            <React.Fragment key={out.n}>
              <IORow
                label={out.label}
                sublabel={`Output ${out.n} · ${out.pin}`}
                type="Output"
                value={out.value}
                onToggle={() => robotClient.setSTBOutput(out.idx, !out.value)}
              />
              {i < outputs.length - 1 && <Divider inset />}
            </React.Fragment>
          ))}
        </Card>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  statRow:  { flexDirection: "row", gap: spacing.md },
  statTile: { flex: 1 },
});
