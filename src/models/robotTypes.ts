// The robot types a controller can be (its config `robotType`), how the app names and pictures
// them, and which ones run the ASTRO kinematics (J1 rotary + CoreXY vertical/reach + J4).

export const ROBOT_TYPES = [
  { value: "ASTRO",     label: "ASTRO" },
  { value: "ASTROMini", label: "ASTRO Mini" },
  { value: "CNC4Axis",  label: "4-Axis CNC" },
] as const;

/** True for every ASTRO-family robot (ASTRO, ASTRO Mini): same joints, same kinematics. */
export function isAstroType(robotType?: string | null): boolean {
  return robotType === "ASTRO" || robotType === "ASTROMini";
}

/** Display name for a robot type ("ASTROMini" -> "ASTRO Mini"); unknown types show as-is. */
export function robotTypeLabel(robotType?: string | null): string {
  return ROBOT_TYPES.find(t => t.value === robotType)?.label ?? (robotType || "");
}

const robotImages: Record<string, any> = {
  ASTRO:     require("@/assets/images/ASTRO.png"),
  ASTROMini: require("@/assets/images/ASTRO-Mini.png"),
};
const noRobotImage = require("@/assets/images/no-robot.png");

/** The picture for a robot type, or the generic placeholder. */
export function robotImage(robotType?: string | null): any {
  return (robotType && robotImages[robotType]) ?? noRobotImage;
}
